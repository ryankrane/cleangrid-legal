// Reads the data files that Instagram and TikTok make for people. Everything stays in this browser tab.
// Runs in a worker, so nothing here may use the DOM.
(() => {
'use strict';

const LISTS = ['followers', 'following', 'pending', 'reposts', 'comments', 'captions', 'bio'];
/** Unpacked bytes for one call. Years of activity stay well below this; a zip bomb doesn't. */
const MAX_BYTES = 300e6;
const MAX_DIRECTORY = 64e6;
const MAX_FILES = 2000;

class ReadError extends Error {
  constructor(code, list) {
    super(list ? `${code}: ${list}` : code);
    this.name = 'ReadError';
    this.code = code;
    if (list) this.list = list;
  }
}
const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isText = (x) => typeof x === 'string';
/** What was read from HTML is marked with symbols, which no JSON file can contain. */
const AT = Symbol('at');
const PERSON = Symbol('person');

// MARK: ZIP

/** Lists the files in a ZIP, or returns null if this isn't one. Only the end of the file is read. */
async function zipEntries(file) {
  const start = new DataView(await file.slice(0, 4).arrayBuffer());
  const magic = start.byteLength === 4 ? start.getUint32(0, true) : 0;
  if (magic !== 0x04034b50 && magic !== 0x06054b50) return null;

  // The end record is followed by a comment of at most 65,535 bytes, and preceded by the ZIP64 pointer.
  const tailStart = Math.max(0, file.size - 22 - 65535 - 20);
  const tail = new DataView(await file.slice(tailStart).arrayBuffer());
  let end = tail.byteLength - 22;
  while (end >= 0 && !(tail.getUint32(end, true) === 0x06054b50 && end + 22 + tail.getUint16(end + 20, true) <= tail.byteLength)) end--;
  if (end < 0) throw new ReadError('damaged');
  let count = tail.getUint16(end + 10, true);
  let size = tail.getUint32(end + 12, true);
  let offset = tail.getUint32(end + 16, true);
  if ((count === 0xffff || size === 0xffffffff || offset === 0xffffffff) && end >= 20 && tail.getUint32(end - 20, true) === 0x07064b50) {
    const at = Number(tail.getBigUint64(end - 12, true));
    const record = new DataView(await file.slice(at, at + 56).arrayBuffer());
    if (record.byteLength < 56 || record.getUint32(0, true) !== 0x06064b50) throw new ReadError('damaged');
    count = Number(record.getBigUint64(32, true));
    size = Number(record.getBigUint64(40, true));
    offset = Number(record.getBigUint64(48, true));
  }
  if (offset + size > file.size) throw new ReadError('damaged');
  if (size > MAX_DIRECTORY) throw new ReadError('too-large');

  const bytes = new Uint8Array(await file.slice(offset, offset + size).arrayBuffer());
  const view = new DataView(bytes.buffer);
  const decoder = new TextDecoder();
  const entries = [];
  for (let at = 0; entries.length < count;) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw new ReadError('damaged');
    const nameEnd = at + 46 + view.getUint16(at + 28, true);
    const extraEnd = nameEnd + view.getUint16(at + 30, true);
    if (extraEnd > bytes.length) throw new ReadError('damaged');
    const entry = {
      path: decoder.decode(bytes.subarray(at + 46, nameEnd)).replace(/\\/g, '/'),
      encrypted: (view.getUint16(at + 8, true) & 1) === 1,
      method: view.getUint16(at + 10, true),
      date: dosDate(view.getUint16(at + 14, true), view.getUint16(at + 12, true)),
      size: view.getUint32(at + 24, true),
      packed: view.getUint32(at + 20, true),
      offset: view.getUint32(at + 42, true),
    };
    // ZIP64 keeps the numbers that didn't fit in an extra field, in this order.
    for (let field = nameEnd; field + 4 <= extraEnd; field += 4 + view.getUint16(field + 2, true)) {
      if (view.getUint16(field, true) !== 1) continue;
      let next = field + 4;
      const fieldEnd = Math.min(extraEnd, next + view.getUint16(field + 2, true));
      for (const key of ['size', 'packed', 'offset']) {
        if (entry[key] !== 0xffffffff) continue;
        if (next + 8 > fieldEnd) throw new ReadError('damaged');
        entry[key] = Number(view.getBigUint64(next, true));
        next += 8;
      }
      break;
    }
    entries.push(entry);
    at = extraEnd + view.getUint16(at + 32, true);
  }
  return entries;
}

/** ZIP doesn't say which time zone this is, so it can be some hours off. */
function dosDate(day, time) {
  return plausible(Date.UTC(1980 + (day >> 9), ((day >> 5) & 15) - 1, day & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2));
}

async function unzip(file, entry, budget) {
  if (entry.encrypted || entry.method === 99) throw new ReadError('encrypted');
  if (entry.method !== 0 && entry.method !== 8) throw new ReadError('damaged');
  if (entry.size > budget.left) throw new ReadError('too-large');
  const head = new DataView(await file.slice(entry.offset, entry.offset + 30).arrayBuffer());
  if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) throw new ReadError('damaged');
  const start = entry.offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  if (start + entry.packed > file.size) throw new ReadError('damaged');
  if (entry.size === 0) return '';
  let stream = file.slice(start, start + entry.packed).stream();
  if (entry.method === 8 && typeof DecompressionStream === 'undefined') throw new ReadError('old-browser');
  if (entry.method === 8) stream = stream.pipeThrough(new DecompressionStream('deflate-raw'));
  return readText(stream, budget, entry.size);
}

/** `size` is what the ZIP claims. A claim that is too small must not get around the limit. */
async function readText(stream, budget, size) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const pieces = [];
  let length = 0;
  for (;;) {
    let step;
    try { step = await reader.read(); } catch { throw new ReadError('damaged'); }
    if (step.done) break;
    length += step.value.length;
    if (length > size) {
      reader.cancel().catch(() => {});
      throw new ReadError('damaged');
    }
    pieces.push(decoder.decode(step.value, { stream: true }));
  }
  if (length !== size) throw new ReadError('damaged');
  budget.left -= length;
  pieces.push(decoder.decode());
  return pieces.join('');
}

// MARK: Dates, names and links

/** Zero, 1970 and dates in the far future all mean that the date isn't known. */
function plausible(ms) {
  return ms > Date.UTC(2004, 0) && ms < Date.now() + 2 * 864e5 ? ms : null;
}

const unixDate = (seconds) => plausible(Number(seconds) * 1000);

/** Read bare TikTok times as UTC. Honor an explicit offset; never roll April 31 into May. */
function utcDate(text) {
  const m = isText(text) && /^\s*(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)(\.\d+)?\s*(UTC|Z|[+-]\d\d:?\d\d)?\s*$/i.exec(text);
  if (!m) return null;
  const local = m[1] + 'T' + m[2];
  const check = Date.parse(local + 'Z');
  if (!Number.isFinite(check) || new Date(check).toISOString().slice(0, 19) !== local) return null;
  const zone = m[4]?.startsWith('+') || m[4]?.startsWith('-') ? m[4] : 'Z';
  return plausible(Date.parse(local + (m[3] ?? '') + zone));
}

// Instagram writes the months of its HTML files in the language of the export. Keyed by the first letters.
const MONTHS = new Map([
  'jan ene gen janv oca sty янв ian', 'feb fev fév febr şub lut фев févr', 'mar mär mars mrt märz мар', 'apr abr avr avri nis kwi апр',
  'may mai mei maj mag май мая', 'jun juin giu haz cze июн', 'jul juil lug tem lip июл', 'aug ago aoû août agu ağu sie авг',
  'sep set sept eyl wrz сен', 'oct okt out ott eki paź окт', 'nov kas lis ноя', 'dec dez dic déc des ara gru дек',
].flatMap((names, month) => names.split(' ').map((name) => [name, month])));

/** "Aug 10, 2026 6:32 pm". The time zone isn't stated, so only the day is worth showing. */
function htmlDate(text) {
  if (text.length > 60) return undefined;
  const m = /^\s*([^\s\d]{2,12}|\d{1,2}月)\s*(\d{1,2})[,日]?\s+(\d{4}),?\s+(\d{1,2}):(\d\d)(?::\d\d)?\s*([ap]?)/iu.exec(text);
  if (!m) return undefined;
  const word = m[1].toLowerCase().replace('.', '');
  const month = /^\d/.test(word) ? parseInt(word, 10) - 1 : MONTHS.get(word) ?? MONTHS.get(word.slice(0, 4)) ?? MONTHS.get(word.slice(0, 3));
  if (month === undefined) return null;
  const hour = m[6] ? (+m[4] % 12) + (m[6].toLowerCase() === 'p' ? 12 : 0) : +m[4];
  return plausible(Date.UTC(+m[3], month, +m[2], hour, +m[5]));
}

/** A link to keep, or null. What isn't on these sites could lead anywhere. */
function safeLink(value) {
  if (!isText(value) || value.length > 2000) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  return /(^|\.)(tiktok|tiktokv|instagram)\.com$/.test(url.hostname) ? url.href : null;
}

/** Instagram stores UTF-8 bytes as if each were a letter, so "é" arrives as "Ã©". Text that is already right stays as it is. */
function repair(text) {
  if (!/[\x80-\xff]/.test(text) || /[^\x00-\xff]/.test(text)) return text;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(text, (c) => c.charCodeAt(0)));
  } catch { return text; }
}

const handle = (value) => (isText(value) && /^[A-Za-z0-9._]{1,30}$/.test(value.trim()) ? value.trim() : null);

function handleFromLink(value) {
  const m = isText(value) && value.length < 200 && /^https:\/\/(?:www\.)?instagram\.com\/(?:_u\/)?([^/?#]+)\/?$/.exec(value);
  return m ? handle(m[1]) : null;
}

/**
 * Some entries have no name, because the account is gone. A few of those are normal and are counted. More of them, or a
 * list without any name, means that the format has changed, and then everyone we missed would look like someone who doesn't follow.
 */
function makeList(name, people) {
  const known = new Map();
  let unreadable = 0;
  for (const person of people) {
    if (!person.name) { unreadable++; continue; }
    const id = person.name.toLowerCase();
    const earlier = known.get(id);
    if (!earlier) known.set(id, { name: person.name, at: person.at });
    else if (person.at > (earlier.at ?? 0)) earlier.at = person.at;
  }
  if (unreadable && (!known.size || unreadable > Math.max(5, people.length * 0.1))) throw new ReadError('unreadable-list', name);
  return { list: newestFirst([...known.values()]), unreadable };
}

const newestFirst = (items) => items.sort((a, b) => (b.at ?? 0) - (a.at ?? 0));

/** The same text can be in two of Instagram's files. */
function uniqueTexts(items) {
  const known = new Set();
  return newestFirst(items.filter((item) => {
    const key = `${item.at}|${item.link}|${item.text}`;
    return !known.has(key) && known.add(key);
  }));
}

// MARK: Instagram, JSON

/** The records of a file: a bare list, a list under some key, or a single record that was never put in a list. */
function records(root, name) {
  if (Array.isArray(root)) return root;
  if (isObject(root)) {
    if (['string_list_data', 'label_values', 'string_map_data'].some((key) => key in root) || Array.isArray(root.media)) return [root];
    const lists = Object.values(root).filter(Array.isArray);
    if (lists.length) return lists.flat();
  }
  throw new ReadError('unreadable-list', name);
}

/** All {label, value, href} in a record, at any depth, because Instagram nests them. */
function labels(record) {
  const found = [];
  const open = [[record.label_values, 0]];
  while (open.length && found.length < 500) {
    const [value, depth] = open.pop();
    if (!Array.isArray(value) || depth > 8) continue;
    for (const item of value) {
      if (!isObject(item)) continue;
      if (isText(item.label)) found.push(item);
      open.push([item.dict, depth + 1]);
    }
  }
  return found;
}

/**
 * Which label holds the username. Labels are translated, so it is found by its values. Looking at one record isn't enough: a
 * person's name can look like a username too.
 */
function usernameLabel(all) {
  if (!all.length) return null;
  const seen = new Map();
  for (const items of all) {
    const own = new Set();
    for (const { label, value } of items) {
      if (own.has(label)) continue;
      own.add(label);
      const tally = seen.get(label) ?? { valid: 0, lower: 0 };
      if (handle(value)) {
        tally.valid++;
        if (value === value.toLowerCase()) tally.lower++;
      }
      seen.set(label, tally);
    }
  }
  if (seen.get('Username')?.valid) return 'Username';
  const likely = [...seen].filter(([, tally]) => tally.valid >= all.length * 0.9).sort((a, b) => b[1].lower - a[1].lower);
  if (!likely.length || (likely.length > 1 && likely[0][1].lower === likely[1][1].lower)) return null;
  return likely[0][0];
}

function person(record, label) {
  if (!isObject(record)) return { name: null, at: null };
  if (record[PERSON]) return record[PERSON];
  if (Array.isArray(record.label_values)) {
    const name = label === null ? null : labels(record).filter((item) => item.label === label).map((item) => handle(item.value)).find(Boolean);
    return { name: name ?? null, at: record[AT] ?? unixDate(record.timestamp) };
  }
  // Instagram has moved the username between these fields before.
  const detail = Array.isArray(record.string_list_data) && isObject(record.string_list_data[0]) ? record.string_list_data[0] : {};
  return { name: handle(detail.value) ?? handle(record.title) ?? handleFromLink(detail.href), at: unixDate(detail.timestamp) };
}

function relationships(files) {
  const all = Object.values(files).flat();
  const label = usernameLabel(all.filter((r) => isObject(r) && Array.isArray(r.label_values)).map(labels));
  return (name) => files[name] && makeList(name, files[name].map((record) => person(record, label)));
}

const firstPostLink = (values) => values.map(safeLink).find((link) => link && /instagram\.com\/(?:[^/]+\/)?(p|reel|reels|tv)\//.test(link)) ?? null;

function instagramReposts(list) {
  return newestFirst(list.filter(isObject).map((record) => {
    const items = Array.isArray(record.string_list_data) ? record.string_list_data.filter(isObject) : labels(record);
    return { link: firstPostLink(items.flatMap((item) => [item.href, item.value])), at: record[AT] ?? unixDate(record.timestamp ?? items[0]?.timestamp) };
  }));
}

/** Instagram says whose post a comment is on, but never which post, so there is no link. */
function instagramComments(list) {
  const comments = [];
  let skipped = 0;
  for (const record of list) {
    const map = isObject(record) && isObject(record.string_map_data) ? record.string_map_data : null;
    const fields = map ? Object.entries(map).filter(([, field]) => isObject(field)).map(([label, field]) => ({ ...field, label }))
      : isObject(record) ? labels(record) : [];
    if (!fields.length) { skipped++; continue; }
    const at = record[AT] ?? fields.map((field) => unixDate(field.timestamp)).find(Boolean) ?? unixDate(record.timestamp);
    let text = fields.find((field) => field.label === 'Comment')?.value;
    if (!isText(text) && !fields.some((field) => /^(Comment|Media Owner|Time)$/.test(field.label))) {
      // Translated labels. The comment comes before the owner of the post; on its own, a username could be either.
      const texts = fields.map((field) => field.value).filter((value) => isText(value) && value.trim() && htmlDate(value) === undefined);
      if (texts.length > 1 || (texts.length && !handle(texts[0]))) [text] = texts;
      else skipped++;
    }
    // A comment that was only a GIF has no text.
    if (isText(text) && text.trim()) comments.push({ text: repair(text).trim(), at, link: null });
  }
  if (list.length && !comments.length && skipped) throw new ReadError('unreadable-list', 'comments');
  return { items: comments, skipped };
}

function instagramCaptions(list) {
  const captions = [];
  let skipped = 0;
  const labelled = list.filter((record) => isObject(record) && Array.isArray(record.label_values));
  const label = captionLabel(labelled);
  for (const record of list) {
    if (!isObject(record)) { skipped++; continue; }
    if (Array.isArray(record.label_values)) {
      const own = record.label_values.filter(isObject);
      const text = own.find((item) => item.label === label)?.value;
      if (isText(text) && text.trim()) {
        captions.push({ text: repair(text).trim(), at: record[AT] ?? unixDate(record.timestamp), link: firstPostLink(own.map((item) => item.href)) });
      }
      continue;
    }
    const media = Array.isArray(record.media) ? record.media.filter(isObject) : [];
    if (!media.length && !isText(record.title)) { skipped++; continue; }
    // A post with several pictures has its caption outside, one with a single picture has it on the picture.
    const at = unixDate(record.creation_timestamp) ?? unixDate(media[0]?.creation_timestamp);
    const texts = isText(record.title) && record.title.trim() ? [record.title] : media.map((item) => item.title);
    for (const text of new Set(texts)) if (isText(text) && text.trim()) captions.push({ text: repair(text).trim(), at, link: null });
  }
  if (list.length && skipped === list.length) throw new ReadError('unreadable-list', 'captions');
  return { items: captions, skipped };
}

/** "Caption", or in another language the label with the most text. */
function captionLabel(list) {
  const lengths = new Map();
  for (const record of list) {
    for (const item of record.label_values) {
      if (!isObject(item) || !isText(item.label) || !isText(item.value) || item.href || /^https?:/.test(item.value)) continue;
      if (item.label === 'Caption') return 'Caption';
      lengths.set(item.label, (lengths.get(item.label) ?? 0) + item.value.length);
    }
  }
  return [...lengths].sort((a, b) => b[1] - a[1])[0]?.[0];
}

// MARK: Instagram, HTML

const ENTITIES = new Map(Object.entries({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }));
function unescape(text) {
  return text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,4}));/gi, (whole, decimal, hex, name) => {
    if (name) return ENTITIES.get(name.toLowerCase()) ?? whole;
    const code = decimal ? parseInt(decimal, 10) : parseInt(hex, 16);
    return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
  });
}

/**
 * The records of an HTML file in the same form as those of a JSON file. The class names have been the same in every export and
 * language seen: `_a6-g` a record (can be nested), `_a6-h` its heading, `_a6_q` a label, `_a6_r` its value.
 */
function htmlRecords(html) {
  const found = [];
  let depth = 0;
  let box = null;
  let cell = null;
  let heading = null;
  const closeCell = () => {
    if (!cell) return;
    if (cell.isLabel) {
      box.label = cell.label.trim();
      if (cell.value.trim()) box.pairs.push({ label: box.label, value: cell.value.trim() });
    } else if (box.label) box.pairs.push({ label: box.label, value: (cell.label + cell.value).trim() });
    cell = null;
  };
  // Every repetition stops at the next "<", so that a file full of them takes no longer than any other.
  const token = /<(\/?)([a-z][a-z0-9]{0,9})(?![a-z0-9])([^<>]*)>|[^<]+/gi;
  for (let m; (m = token.exec(html));) {
    if (m[2] === undefined) {
      if (!box) continue;
      const text = unescape(m[0]);
      const at = htmlDate(text);
      if (at !== undefined) box.at = at;
      if (cell) cell[cell.inside ? 'value' : 'label'] += text;
      if (heading) heading.text += text;
      continue;
    }
    const tag = m[2].toLowerCase();
    const classes = m[1] ? '' : /class="([^"]*)"/.exec(m[3])?.[1] ?? '';
    if (tag === 'div' && !m[1]) {
      depth++;
      if (cell) cell.inside = true;
      if (!box && /(^|\s)_a6-g(\s|$)/.test(classes)) box = { depth, at: null, pairs: [], links: [], headings: [], label: '' };
    }
    if (!box) {
      if (tag === 'div' && m[1]) depth--;
      continue;
    }
    if (!m[1] && /(^|\s)_a6-h(\s|$)/.test(classes)) heading = { tag, depth, text: '' };
    else if (m[1] && heading && tag === heading.tag && (tag !== 'div' || depth === heading.depth)) {
      box.headings.push(heading.text.trim());
      heading = null;
    }
    if (tag === 'td') {
      closeCell();
      if (!m[1]) cell = { isLabel: /_a6_q/.test(classes), label: '', value: '', inside: false };
    } else if (tag === 'br' && (cell || heading)) {
      if (cell) cell[cell.inside ? 'value' : 'label'] += '\n';
      if (heading) heading.text += '\n';
    } else if (tag === 'a' && !m[1] && box.links.length < 50) {
      const href = /href="([^"]*)"/.exec(m[3])?.[1];
      if (href) box.links.push(unescape(href));
    } else if (tag === 'div' && m[1] && depth-- === box.depth) {
      closeCell();
      found.push(box);
      box = heading = null;
    }
  }
  return found;
}

function htmlList(html, kind) {
  const boxes = htmlRecords(html);
  // An empty list and a changed layout look the same here.
  if (!boxes.length) throw new ReadError('unreadable-list', kind);
  return boxes.map(({ at, pairs, links, headings }) => {
    if (kind === 'captions') return pairs.length ? { label_values: pairs, [AT]: at } : { title: headings.find(Boolean) ?? '', [AT]: at };
    if (pairs.length || kind === 'comments') return { label_values: pairs, [AT]: at };
    if (kind === 'reposts') return { label_values: links.map((href) => ({ label: '', href })), [AT]: at };
    return { [PERSON]: { name: links.map(handleFromLink).find(Boolean) ?? headings.map(handle).find(Boolean) ?? null, at } };
  });
}

function htmlCaptions(list) {
  const captions = list.filter((record) => record.title).map((record) => ({ text: record.title, at: record[AT], link: null }));
  const labelled = list.filter((record) => record.label_values);
  if (labelled.length) captions.push(...instagramCaptions(labelled).items);
  if (!captions.length) throw new ReadError('unreadable-list', 'captions');
  return { items: captions, skipped: 0 };
}

const htmlMadeAt = (html) => plausible(Date.parse(/<time[^<>]{0,200}datetime="([^"<>]{10,40})"/.exec(html.slice(0, 200000))?.[1]));

// MARK: TikTok

const plain = (key) => key.toLowerCase().replace(/[\s_-]/g, '');
/** TikTok writes "N/A" or "None" where it has nothing. */
const given = (value) => {
  const text = isText(value) ? value.trim() : typeof value === 'number' ? String(value) : '';
  return /^(n\/a|none)?$/i.test(text) ? null : text;
};
const count = (value) => (/^\d{1,12}$/.test(given(value) ?? '') ? Number(given(value)) : null);
const fieldsOf = (entry) => new Map(Object.entries(entry).map(([key, value]) => [plain(key), value]));
const tiktokName = (value) => {
  const name = given(value)?.replace(/^@/, '');
  return name && /^[^\s/@<>"]{1,60}$/.test(name) ? name : null;
};

/** TikTok has moved its lists around several times, so they are found by their own names and not by their path. */
function tiktokJSON(root) {
  const found = { lists: {}, profile: null, isTikTok: false };
  const open = [[root, '', 0]];
  const sections = /^(youractivity|activity|profileandsettings|likesandfavorites|appsettings|tiktokshop|directmessages?|loginhistory)$/;
  while (open.length) {
    const [group, name, depth] = open.pop();
    for (const [key, value] of Object.entries(group)) {
      const id = plain(key);
      if (depth === 0 && sections.test(id)) found.isTikTok = true;
      // The keys in here are other people's usernames.
      if (/^(directmessage|chathistory)/.test(id)) continue;
      const kind = id === 'fanslist' ? 'followers'
        : id === 'following' && /^following(list)?$/.test(name) ? 'following'
        : id === 'repostlist' ? 'reposts'
        : id === 'commentslist' ? 'comments'
        // The videos somebody watched have the same name.
        : id === 'videolist' && /^(posts?|videos?)$/.test(name) ? 'captions' : null;
      if (kind) {
        found.isTikTok = true;
        // null is TikTok's way to write an empty list. A list that isn't in the export has no key at all.
        if (value !== null && !Array.isArray(value)) throw new ReadError('unreadable-list', kind);
        found.lists[kind] = (found.lists[kind] ?? []).concat(value ?? []);
      } else if (isObject(value)) {
        if (id === 'profilemap') {
          found.isTikTok = true;
          found.profile = fieldsOf(value);
        }
        if (depth < 8) open.push([value, id, depth + 1]);
      }
    }
  }
  return found;
}

/** Labels end a text that runs over several lines, so only the ones that are known count. */
const TXT_LABELS = new Set(['date', 'creationtime', 'username', 'link', 'comment', 'photo', 'video', 'sticker', 'url', 'originalposturl',
  'originalpostlink', 'originalpostlandingpagelink', 'like', 'likes', 'whocanview', 'allowcomments', 'allowstitches', 'allowduets', 'allowstickers',
  'allowsharingtostory', 'contentdisclosure', 'aigeneratedcontent', 'sound', 'location', 'title', 'addyourstext', 'coverimage', 'alternatetext']);
const TXT_PROFILE = new Set(['username', 'nickname', 'displayname', 'biodescription', 'followercount', 'followingcount', 'emailaddress',
  'telephonenumber', 'birthdate', 'birthday', 'accountregion', 'likesreceived', 'like(s)received', 'profilephoto', 'profilevideo', 'inferredgender',
  'selfdeclaredgender', 'gender', 'derivedgender', 'aiself', 'lemon8link', 'instagramlink', 'youtubelink', 'platforminfo', 'platforminformation', 'app']);

function txtEntries(text, known, startsWithDate) {
  const entries = [];
  let entry = null;
  let label = null;
  for (const line of text.split(/\r?\n/)) {
    const m = /^([^:]{1,40}):{1,2}(?:\s(.*))?$/.exec(line);
    const id = m && plain(m[1]);
    if (id && known.has(id)) {
      const isDate = id === 'date' || id === 'creationtime';
      if (startsWithDate ? isDate : !entry) entries.push(entry = new Map());
      if (!entry) continue;
      label = isDate ? 'date' : id;
      entry.set(label, m[2] ?? '');
    } else if (entry && label) entry.set(label, `${entry.get(label)}\n${line}`);
  }
  return entries;
}

const TXT_FILES = new Map(Object.entries({
  follower: 'followers', followers: 'followers', following: 'following', reposts: 'reposts', comments: 'comments', posts: 'captions',
  'profile info': 'profile', 'profile information': 'profile',
}));
const TXT_OTHERS = /^(like list|favorite (videos|sounds|effects|hashtags|collection)|share history|watch history|browsing history|video browsing history|searches|search history|login history|block list|blocklist|direct messages?|settings|status|ads interests)$/;

function tiktokTXT(files) {
  const found = { lists: {}, profile: null, isTikTok: true };
  for (const { kind, text } of files) {
    if (kind === 'profile') {
      found.profile = txtEntries(text, TXT_PROFILE, false)[0] ?? null;
      continue;
    }
    const entries = txtEntries(text, TXT_LABELS, true);
    if (!entries.length && text.trim()) throw new ReadError('unreadable-list', kind);
    found.lists[kind] = (found.lists[kind] ?? []).concat(entries);
  }
  return found;
}

const LINK_FIELDS = ['originalposturl', 'originalpostlink', 'originalpostlandingpagelink', 'url', 'link', 'videolink'];

function tiktokList(kind, list) {
  const entries = list.map((entry) => (entry instanceof Map ? entry : isObject(entry) ? fieldsOf(entry) : new Map()));
  const at = (entry) => utcDate(entry.get('date') ?? entry.get('creationtime'));
  const link = (entry) => LINK_FIELDS.map((key) => safeLink(given(entry.get(key)))).find(Boolean) ?? null;
  if (kind === 'followers' || kind === 'following') {
    return makeList(kind, entries.map((entry) => ({ name: tiktokName(entry.get('username')), at: at(entry) })));
  }
  if (kind === 'reposts') return newestFirst(entries.map((entry) => ({ link: link(entry), at: at(entry) })));
  const field = kind === 'comments' ? ['comment', 'commentcontent'] : ['title'];
  if (entries.length && !entries.some((entry) => field.some((key) => entry.has(key)))) {
    // Posts without a title may leave the field out, but a comment always has one.
    if (kind === 'comments') throw new ReadError('unreadable-list', kind);
  }
  return uniqueTexts(entries.flatMap((entry) => {
    const text = field.map((key) => given(entry.get(key))).find(Boolean);
    return text ? [{ text, at: at(entry), link: link(entry) }] : [];
  }));
}

// MARK: Which file is which

const INSTAGRAM_FILES = [
  [/^followers(?:_(\d+))?$/, 'followers'], [/^following(?:_(\d+))?$/, 'following'], [/^pending_follow_requests$/, 'pending'],
  [/^reposts$/, 'reposts', /^media$/], [/^post_comments(?:_(\d+))?$/, 'comments'], [/^reels_comments$/, 'comments'],
  [/^hype$/, 'comments', /^comments$/], [/^posts(?:_(\d+))?$/, 'captions', /^(media|content)$/], [/^reels$/, 'captions', /^(media|content)$/],
  [/^igtv_videos$/, 'captions', /^(media|content)$/], [/^personal_information$/, 'profile'],
];

/** Threads puts files with the same names into Instagram's ZIP, about other followers. */
const isThreads = (path) => /(^|\/)threads\//i.test(path);

/** What a file is, going by its path. `key` is the same for two copies of one file. */
function classify(path) {
  const parts = path.split('/').filter(Boolean);
  const file = parts.pop() ?? '';
  const folders = parts.map((part) => part.toLowerCase());
  if (file.startsWith('._') || folders.includes('__macosx') || isThreads(path)) return null;
  // A second download of the same loose file is called "following (1).json" or "following 2.json".
  const m = /^(.+?)(?: ?\(\d+\)| \d+)?\.(json|html?|txt)$/i.exec(file);
  if (!m) return null;
  const [name, extension] = [m[1].toLowerCase(), m[2].toLowerCase().replace(/^htm$/, 'html')];
  if (extension === 'txt') {
    const kind = TXT_FILES.get(name);
    return { network: kind || TXT_OTHERS.test(name) ? 'tiktok' : null, kind, extension, key: name };
  }
  if (extension === 'json' && /^user_data/.test(name)) return { network: 'tiktok', kind: 'all', extension, key: 'all' };
  for (const [pattern, kind, folder] of INSTAGRAM_FILES) {
    const match = pattern.exec(name);
    if (match && (!folder || !folders.length || folder.test(folders.at(-1)))) {
      return { network: 'instagram', kind, extension, key: name, part: match[1] ? Number(match[1]) : null };
    }
  }
  return { network: null, extension, key: name };
}

function ownerFromName(name) {
  const m = /(?:^|\/)instagram-([A-Za-z0-9._]{1,30})-(\d{4})-(\d\d)-(\d\d)/.exec(name);
  return m && { owner: m[1], day: plausible(Date.UTC(+m[2], m[3] - 1, +m[4], 12)) };
}

/** Turns what was chosen into a list of sources: each ZIP is one, and all loose files together are one. */
async function openSources(files, budget) {
  const sources = [];
  const loose = { items: [], named: null, isZip: false };
  for (const file of files) {
    const entries = await zipEntries(file);
    if (!entries) {
      const item = classify(file.webkitRelativePath || file.name || '');
      if (!item) continue;
      const open = () => {
        if (file.size > budget.left) throw new ReadError('too-large');
        return readText(file.stream(), budget, file.size);
      };
      loose.items.push({ ...item, date: file.lastModified ?? 0, open });
      continue;
    }
    const source = { items: [], named: ownerFromName(file.name || ''), isZip: true };
    for (const entry of entries) {
      if (entry.path.endsWith('/')) continue;
      source.named ??= ownerFromName(entry.path);
      const item = classify(entry.path);
      if (/(^|\/)(your_instagram_activity|followers_and_following)\//.test(entry.path) && !isThreads(entry.path)) source.isInstagram = true;
      if (!item) continue;
      source.items.push({ ...item, date: entry.date, open: () => unzip(file, entry, budget) });
    }
    if (entries.some((entry) => /(^|\/)your_facebook_activity\//.test(entry.path))) Object.assign(source, { items: [], isInstagram: false });
    sources.push(source);
  }
  if (loose.items.length) sources.push(loose);
  for (const source of sources) source.items = withoutCopies(source.items);
  if (sources.reduce((sum, source) => sum + source.items.filter((item) => item.network).length, 0) > MAX_FILES) throw new ReadError('too-large');
  return sources;
}

/** Of two copies of an Instagram list only the newer one counts. TikTok's files are compared later, because they name their owner. */
function withoutCopies(items) {
  const newest = new Map();
  for (const item of items) {
    const key = item.network === 'instagram' ? `${item.key}.${item.extension}` : item;
    if (!(newest.get(key)?.date > item.date)) newest.set(key, item);
  }
  return [...newest.values()];
}

function parseJSON(text) {
  try { return JSON.parse(text); } catch { return undefined; }
}

/** Looks inside files whose names say nothing. */
async function identify(source) {
  const known = (network) => source.items.some((item) => item.network === network);
  if (known('instagram') || source.isInstagram) {
    source.isInstagram = true;
    source.isTikTok = known('tiktok') && source.items.some((item) => item.kind === 'all');
    if (!source.isTikTok || source.isZip) return;
  }
  source.isTikTok = known('tiktok');
  let isTranslated = false;
  for (const item of source.items.filter((item) => !item.network).slice(0, 30)) {
    if (item.extension === 'html') continue;
    const text = await item.open();
    if (item.extension === 'txt') {
      const label = /^([^:\r\n]{1,40}):{1,2} ?\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/m.exec(text.slice(0, 5000))?.[1];
      // Some languages also say "Date", but they still translate the names of the files.
      if (label && (!known('tiktok') || !/^(date|creation time|time)$/i.test(label))) isTranslated = true;
      continue;
    }
    const root = parseJSON(text);
    if (root === undefined && /"(FansList|ProfileMap|Your Activity|Profile And Settings|RepostList)"/.test(text)) throw new ReadError('damaged');
    if (isObject(root) && tiktokJSON(root).isTikTok) {
      Object.assign(item, { network: 'tiktok', kind: 'all', open: async () => text });
      source.isTikTok = true;
    } else if (isObject(root) && 'relationships_following' in root) {
      Object.assign(item, { network: 'instagram', kind: 'following', open: async () => text });
      source.isInstagram = true;
    }
  }
  if (isTranslated && !source.isInstagram && !source.items.some((item) => item.kind === 'all')) throw new ReadError('translated-txt');
}

function madeAt(source, items) {
  const newest = items.reduce((latest, item) => Math.max(latest, item.date ?? 0), 0) || null;
  const day = source.named?.day ?? null;
  // The dates inside are more exact, unless someone packed the files again later.
  return newest && (!day || Math.abs(newest - day) < 2 * 864e5) ? newest : day;
}

// MARK: Putting it together

/**
 * `lists` names the lists the caller needs. One of those that can't be read stops everything. Without `lists` that is so for
 * followers and following; any other list that can't be read is null and named in `failed`, so that a page about followers
 * doesn't stop at somebody's comments.
 */
async function read(files, { want = 'any', lists = null } = {}) {
  files = Array.from(files ?? []);
  if (!files.length || files.every((file) => file.size === 0)) throw new ReadError('empty');
  const budget = { left: MAX_BYTES };
  const sources = await openSources(files, budget);
  for (const source of sources) await identify(source);
  const instagram = sources.filter((source) => source.isInstagram);
  const tiktok = sources.filter((source) => source.isTikTok);
  if (instagram.length && tiktok.length) throw new ReadError('two-networks');
  if (!instagram.length && !tiktok.length) throw new ReadError('not-export');
  const network = instagram.length ? 'instagram' : 'tiktok';
  if (want !== 'any' && want !== network) throw new ReadError('wrong-network');

  const failed = new Set();
  const result = {
    network, format: 'json', owner: null, madeAt: null,
    // For files without a date inside: when the device says they were last changed
    modified: Math.max(0, ...files.map((file) => file.lastModified ?? 0)) || null,
    followers: null, following: null, pending: null,
    counts: { followers: null, following: null }, reposts: null, comments: null, captions: null, bio: null,
    parts: { missingFollowerPart: false, missingCommentPart: false, loose: false, mixedDates: false }, skipped: { comments: 0, captions: 0 }, failed: [],
  };
  const context = {
    result,
    wants: (kind) => !lists || kind === 'profile' || lists.includes(kind),
    /** Runs `work`, and lets a list that nobody asked for by name fail on its own. */
    async attempt(kind, work) {
      try { return await work(); } catch (error) {
        if (error.code !== 'unreadable-list' || (lists ?? ['followers', 'following']).includes(kind)) throw error;
        failed.add(kind);
        return null;
      }
    },
  };
  await (network === 'instagram' ? readInstagram(instagram, context) : readTikTok(tiktok, context));
  result.failed = [...failed].filter((kind) => LISTS.includes(kind));
  return result;
}

function onlyOwner(names) {
  const owners = new Map(names.filter(Boolean).map((name) => [name.toLowerCase(), name]));
  if (owners.size > 1) throw new ReadError('two-owners');
  return [...owners.values()][0] ?? null;
}

async function readInstagram(sources, { result, wants, attempt }) {
  result.owner = onlyOwner(sources.map((source) => source.named?.owner));
  for (const source of sources) source.madeAt = source.isZip ? madeAt(source, source.items.filter((item) => item.kind)) : null;
  sources.sort((a, b) => (b.madeAt ?? 0) - (a.madeAt ?? 0));

  // An export can come in several ZIPs. But a file that is in two of them means two exports: then only the newer one counts,
  // because people who left in between would otherwise still be there.
  const chosen = new Map();
  const used = new Set();
  const dates = [];
  for (const kind of [...LISTS, 'profile']) {
    if (!wants(kind)) continue;
    let items = [];
    const from = [];
    for (const source of sources) {
      const own = source.items.filter((item) => item.network === 'instagram' && item.kind === kind && item.extension !== 'txt');
      if (!own.length) continue;
      if (items.some((item) => own.some((other) => other.key === item.key))) continue;
      items.push(...own);
      from.push(source);
    }
    if (items.some((item) => item.extension === 'json')) items = items.filter((item) => item.extension === 'json');
    if (!items.length) continue;
    chosen.set(kind, items);
    if (kind === 'followers' || kind === 'following') { dates.push(...from.map((source) => source.madeAt)); if (from.some((source) => !source.isZip)) result.parts.loose = true; }
    if (kind !== 'profile') from.forEach((source) => used.add(source));
  }

  const times = [];
  const load = async (kind, item) => {
    const text = await item.open();
    if (item.extension === 'html') {
      times.push(htmlMadeAt(text));
      return htmlList(text, kind);
    }
    const root = parseJSON(text);
    // Threads' own files, taken out of their folder.
    if (isObject(root) && Object.keys(root).some((key) => key.startsWith('text_post_app'))) return null;
    return records(root, kind);
  };
  const loadAll = async (kind) => {
    const all = [];
    let hasFile = false;
    for (const item of chosen.get(kind) ?? []) {
      const list = await load(kind, item);
      if (!list) continue;
      hasFile = true;
      for (const record of list) all.push(record);
    }
    return hasFile ? all : null;
  };

  const people = {};
  for (const kind of ['followers', 'following', 'pending']) people[kind] = await attempt(kind, () => loadAll(kind));
  const listOf = relationships(Object.fromEntries(Object.entries(people).filter(([, list]) => list)));
  for (const kind of Object.keys(people)) if (people[kind]) result[kind] = await attempt(kind, () => listOf(kind));

  const reposts = await attempt('reposts', () => loadAll('reposts'));
  if (reposts) result.reposts = instagramReposts(reposts);
  for (const [kind, parse] of [['comments', instagramComments], ['captions', instagramCaptions]]) {
    const isHTML = chosen.get(kind)?.[0].extension === 'html';
    const texts = await attempt(kind, async () => {
      const list = await loadAll(kind);
      return list && (isHTML && kind === 'captions' ? htmlCaptions : parse)(list);
    });
    if (!texts) continue;
    result[kind] = uniqueTexts(texts.items);
    result.skipped[kind] = texts.skipped;
  }

  const profile = chosen.get('profile')?.find((item) => item.extension === 'json');
  if (profile) {
    const map = parseJSON(await profile.open())?.profile_user?.[0]?.string_map_data;
    if (isObject(map)) {
      result.owner ??= handle(map.Username?.value);
      if (wants('bio') && isText(map.Bio?.value)) result.bio = repair(map.Bio.value).trim() || null;
    }
  }

  const hasGap = (kind) => {
    const parts = (chosen.get(kind) ?? []).map((item) => item.part).filter((part) => part !== null);
    return parts.length > 0 && Math.max(...parts) !== new Set(parts).size;
  };
  result.parts.missingFollowerPart = hasGap('followers');
  result.parts.missingCommentPart = hasGap('comments');
  // Parts of one export are made within minutes. Two exports would compare June's list with December's.
  result.parts.mixedDates = dates.some((date) => date && dates.some((other) => other && Math.abs(date - other) > 2 * 864e5));
  result.format = (chosen.get('followers') ?? chosen.get('following') ?? [...chosen.values()][0])?.[0].extension ?? 'json';
  result.madeAt = Math.max(0, ...times.map((time) => time ?? 0)) || Math.max(0, ...[...used].map((source) => source.madeAt ?? 0)) || null;
}

async function readTikTok(sources, { result, wants, attempt }) {
  const exports = [];
  for (const source of sources) {
    const items = source.items.filter((item) => item.network === 'tiktok' && item.kind);
    const json = items.filter((item) => item.kind === 'all');
    for (const item of json) {
      const root = parseJSON(await item.open());
      if (root === undefined) throw new ReadError('damaged');
      const found = isObject(root) ? tiktokJSON(root) : null;
      if (!found?.isTikTok) throw new ReadError('not-export');
      exports.push({ ...found, format: 'json', madeAt: source.isZip ? madeAt(source, [item]) : null, order: item.date });
    }
    if (json.length) continue;
    const texts = [];
    for (const item of items) if (item.kind === 'profile' || wants(item.kind)) texts.push({ kind: item.kind, text: await item.open() });
    const found = { lists: {}, profile: null };
    for (const file of texts) {
      const one = await attempt(file.kind, () => tiktokTXT([file]));
      if (one) { Object.assign(found.lists, one.lists); found.profile ??= one.profile; }
    }
    exports.push({ ...found, format: 'txt', madeAt: source.isZip ? madeAt(source, items) : null, order: items[0]?.date });
  }
  // Of two exports, each list comes from the newer one.
  exports.sort((a, b) => (b.madeAt ?? b.order ?? 0) - (a.madeAt ?? a.order ?? 0));
  result.owner = onlyOwner(exports.map(({ profile }) => tiktokName(profile?.get('username'))));
  for (const kind of ['followers', 'following', 'reposts', 'comments', 'captions']) {
    const list = wants(kind) && exports.find(({ lists }) => lists[kind])?.lists[kind];
    if (list) result[kind] = await attempt(kind, () => tiktokList(kind, list));
  }
  const profile = exports.find((one) => one.profile)?.profile;
  if (profile) {
    result.counts = { followers: count(profile.get('followercount')), following: count(profile.get('followingcount')) };
    if (wants('bio')) result.bio = given(profile.get('biodescription'));
  }
  result.format = exports[0].format;
  result.madeAt = exports[0].madeAt;
}

globalThis.UncReader = { read };
})();
