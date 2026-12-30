// The free tools. Nothing here sends or keeps anything: files are read by worker.js, on this device.
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const me = document.currentScript, tool = $('.tool'), net = tool.dataset.net, Net = { instagram: 'Instagram', tiktok: 'TikTok' }[net];
  document.documentElement.classList.add('js');

  /** el('p.soft', { title: 'x' }, 'text', node). Text only ever goes in as text, because names in a file are other people's. */
  function el(what, props, ...inside) {
    const [tag, ...classes] = what.split('.'), node = document.createElement(tag);
    if (classes.length) node.className = classes.join(' ');
    for (const [key, value] of Object.entries(props ?? {})) {
      if (key in node) node[key] = value; else if (value !== null) node.setAttribute(key, value);
    }
    node.append(...inside.flat().filter(x => x !== null && x !== undefined && x !== false));
    return node;
  }
  const num = n => n.toLocaleString('en-US');
  const many = (n, one, more = one + 's') => `${num(n)} ${n === 1 ? one : more}`;
  const day = (at, style = { day: 'numeric', month: 'short', year: 'numeric' }) => at ? new Date(at).toLocaleDateString('en-US', { timeZone: 'UTC', ...style }) : '';
  const month = at => day(at, { month: 'short', year: 'numeric' });
  const say = text => { $('.say').textContent = text; };

  /* ---- The helper that reads ---- */
  let work;
  {
    const parts = me.dataset.parts.split(' ').map(part => new URL(part, me.src).href);
    const waiting = new Map();
    let worker, count = 0, plain;
    // A browser that won't start the helper gets the same scripts in the page itself
    const inPage = () => plain ??= parts.reduce((before, src) => before.then(() => new Promise((done, fail) => {
      document.head.append(el('script', { src, onload: done, onerror: fail }));
    })), Promise.resolve());
    const broken = { code: 'broken' }, late = done => setTimeout(() => done(broken), 120000);
    const alone = ask => inPage().then(() => UncWork(ask), () => broken);
    const giveUp = () => { worker = null; for (const [, { ask, done }] of waiting) alone(ask).then(done); waiting.clear(); };
    try {
      worker = new Worker(URL.createObjectURL(new Blob([`importScripts(${parts.map(part => JSON.stringify(part)).join()})`], { type: 'text/javascript' })));
      worker.onmessage = ({ data }) => { waiting.get(data.id)?.done(data); waiting.delete(data.id); };
      worker.onerror = event => { event.preventDefault(); giveUp(); };
    } catch { inPage().catch(() => {}); }
    work = ask => worker
      ? new Promise(done => { const id = ++count; waiting.set(id, { ask, done }); late(done); worker.postMessage({ id, ...ask }); })
      : alone(ask);
  }

  /* ---- Choosing a file ---- */
  const again = 'Ask for it again and choose ';
  const network = net => ({ instagram: 'Instagram', tiktok: 'TikTok' })[net];
  const reasons = {
    broken: () => 'A part of this page didn’t load, so it can’t open files. Check your connection and load the page again.',
    'old-browser': () => 'This browser is too old to open ZIP files here. Update it, or unpack the file and choose what is inside.',
    'not-export': () => `That doesn’t look like a data file from ${Net ?? 'TikTok or Instagram'}. Choose the ZIP file as you downloaded it.`,
    empty: () => 'That file is empty. The download may not have finished.',
    'too-large': () => `That file is too big to open here. ${again}${tool.dataset.only}.`,
    damaged: () => 'That file is damaged or didn’t finish downloading. Download it again and try the new one.',
    encrypted: () => 'That ZIP has a password on it. Choose the file as it came from the app.',
    'translated-txt': () => `This is TikTok’s text version in a language this page can’t read. ${again}JSON as the file format.`,
    'wrong-network': () => net === 'tiktok' ? ['That’s an Instagram file. ', el('a', { href: '../instagram-unfollowers-checker/' }, 'Open it in the Instagram checker'), '.']
      : ['That’s a TikTok file. ', el('a', { href: '../tiktok-unfollowers-checker/' }, 'Open it in the TikTok checker'), '.'],
    'two-networks': () => 'Those are files from both TikTok and Instagram. Open them one at a time.',
    'two-owners': () => 'Those files belong to different accounts. Open one account at a time.',
    'unreadable-list': ({ list }) => `The file opened, but its list of ${{ followers: 'followers', following: 'accounts you follow' }[list] ?? list} is written in a way this page doesn’t know. No results, because they could be wrong. ${again}JSON as the format.`,
  };
  function dropArea(box, take, lists) {
    const input = $('input[type=file]', box), problem = $('.problem', box);
    const open = async files => {
      files = [...files];
      if (!files.length || box.classList.contains('busy')) return;
      problem.hidden = true;
      box.classList.add('busy');
      say('Reading the file');
      const [answer] = await Promise.all([work({ job: 'read', files, want: net || 'any', lists }), new Promise(r => setTimeout(r, calm.matches ? 0 : 500))]);
      box.classList.remove('busy');
      input.value = '';
      const wrong = answer.value ? take(answer.value) : (reasons[answer.code] ?? reasons.damaged)(answer);
      if (!wrong) return;
      problem.replaceChildren(...[wrong].flat());
      problem.hidden = false;
      say(problem.textContent);
    };
    input.onchange = () => open(input.files);
    let depth = 0;
    box.addEventListener('dragenter', e => { e.preventDefault(); depth++; box.classList.add('over'); });
    box.addEventListener('dragover', e => e.preventDefault());
    box.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; box.classList.remove('over'); } });
    box.addEventListener('drop', async e => {
      e.preventDefault(); depth = 0; box.classList.remove('over');
      const plain = [...e.dataTransfer.files], entries = [...e.dataTransfer.items].map(item => item.webkitGetAsEntry?.()).filter(Boolean);
      open(entries.some(entry => entry.isDirectory) ? await unpacked(entries) : plain);
    });
    return open;
  }
  /** The useful files in a folder, because Macs unpack a ZIP on their own. Threads has lists with the same names, about other people. */
  async function unpacked(entries, found = []) {
    for (const entry of entries) {
      if (found.length >= 500) break;
      if (entry.isDirectory) {
        if (/^(threads|messages|inbox|__MACOSX)$/i.test(entry.name)) continue;
        const reader = entry.createReader();
        for (let more; (more = await new Promise((done, fail) => reader.readEntries(done, fail))).length;) await unpacked(more, found);
      } else if (/\.(zip|json|html|txt)$/i.test(entry.name) && !entry.name.startsWith('.')) found.push(await new Promise((done, fail) => entry.file(done, fail)));
    }
    return found;
  }
  // A file dropped next to the box shouldn't replace the page
  ['dragover', 'drop'].forEach(name => addEventListener(name, e => e.preventDefault()));

  function save(name, content, type) {
    const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
    el('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  const saveCSV = (name, rows) => save(name, '\ufeff' + UncLogic.csv(rows), 'text/csv;charset=utf-8');

  /** A calendar entry, so nobody has to leave an email address. */
  function remind(days, title, note) {
    const at = new Date(Date.now() + days * 864e5), stamp = d => d.toISOString().replace(/[-:]|\.\d+/g, '');
    const local = `${at.getFullYear()}${String(at.getMonth() + 1).padStart(2, 0)}${String(at.getDate()).padStart(2, 0)}`;
    const fold = line => line.replace(/.{60}(?=.)/g, '$&\r\n ');
    save('uncringed-reminder.ics', ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Uncringed//Tools//EN', 'BEGIN:VEVENT', `UID:${crypto.randomUUID()}@uncringed.com`, `DTSTAMP:${stamp(new Date())}`,
      `DTSTART:${local}T100000`, `DTEND:${local}T101500`, `SUMMARY:${title}`, `DESCRIPTION:${note.replace(/[,;]/g, '\\$&')}\\n${location.origin}${location.pathname}`, `URL:${location.origin}${location.pathname}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:PT0S', `DESCRIPTION:${title}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].map(fold).join('\r\n'), 'text/calendar;charset=utf-8');
  }
  $$('[data-remind]').forEach(b => { b.onclick = () => {
    remind(+b.dataset.remind, b.dataset.title, b.dataset.note);
    const saved = el('span.saved', { role: 'status', tabindex: -1 }, 'Calendar entry saved. Open it to add it.');
    b.replaceWith(saved);
    saved.focus({ preventScroll: true });
  }; });

  /** A long list: twenty rows, then a hundred more at a time. */
  function rows(box, list, row, none) {
    let shown = 0;
    const step = () => shown ? 100 : 20;
    const ul = el('ul.rows'), more = el('button.plain', { type: 'button' });
    const add = () => {
      const next = list.slice(shown, shown + step()).map(row), first = next[0];
      ul.append(...next);
      const focus = shown > 0;
      shown += next.length;
      more.hidden = shown >= list.length;
      more.textContent = `Show ${num(Math.min(100, list.length - shown))} more of ${num(list.length - shown)}`;
      if (focus) $('a, button', first)?.focus({ preventScroll: true });
    };
    more.onclick = add;
    // Paper has no button for more
    box.showAll = () => { ul.append(...list.slice(shown).map(row)); shown = list.length; more.hidden = true; };
    add();
    box.replaceChildren(...(list.length ? [ul, more] : [el('p.none', null, none)]));
  }

  function show(result, sample) {
    tool.classList.add('done');
    result.hidden = false;
    $('.is-sample', result).hidden = !sample;
    const h = $('h2', result);
    h.tabIndex = -1;
    h.focus({ preventScroll: true });
    result.scrollIntoView({ block: 'start', behavior: calm.matches ? 'auto' : 'smooth' });
  }

  /* ---- Who doesn't follow back ---- */
  if (tool.dataset.tool === 'follow') {
    const result = $('.result'), box = $('.drop', tool), second = $('.second .drop', result);
    const profile = name => net === 'tiktok' ? `https://www.tiktok.com/@${encodeURIComponent(name)}` : `https://www.instagram.com/${encodeURIComponent(name)}/`;
    const tabs = $('.tabs', result), list = $('.list', result), warn = $('.warn', result), search = $('input[type=search]', result), sort = $('select', result);
    const kept = new Set();
    // The follower number belongs to the file it was typed for
    const typed = new WeakMap(), compared = (first, second, swapped) => UncLogic.compare(first, second, swapped, [typed.get(first), typed.get(second)]);
    let now, change, tab, shown = null, trusted = true, held = false, settled = false, doubt = false, anyway = false, both = true, sample = false;

    const kinds = {
      back: { name: 'Don’t follow you back', people: () => UncLogic.notBack(now), when: 'You followed', none: 'Everyone you follow is in your list of followers.' },
      both: { name: 'Follow each other', people: () => UncLogic.mutual(now), when: 'Followed you', none: 'Nobody is in both lists.' },
      fans: { name: 'You don’t follow back', people: () => UncLogic.fans(now), when: 'Followed you', none: 'You follow everyone who follows you.' },
      pending: { name: 'Requests not answered', people: () => now.pending?.list ?? [], when: 'You asked', none: 'No open requests.' },
      left: { name: 'No longer in your followers', people: () => change.left, when: 'Had followed you', none: 'Nobody is missing from the newer file.' },
      joined: { name: 'New followers', people: () => change.joined, when: 'Followed you', none: 'Nobody new in the newer file.' },
      renamed: { name: 'Probably renamed', people: () => change.renamed, when: 'Followed you', none: '' },
    };
    const people = {};

    let matches = 0, calls;
    function draw() {
      if (!tab) return;
      const words = search.value.trim().replace(/^@/, '').toLowerCase(), kind = kinds[tab];
      let found = people[tab].filter(p => !words || p.name.toLowerCase().includes(words));
      const hidden = tab === 'back' ? found.filter(p => kept.has(p.name)).length : 0;
      if (tab === 'back') found = found.filter(p => !kept.has(p.name) || words);
      const order = { old: (a, b) => (a.at ?? Infinity) - (b.at ?? Infinity), new: (a, b) => (b.at ?? 0) - (a.at ?? 0), name: (a, b) => a.name.localeCompare(b.name) }[sort.value];
      found = [...found].sort(order);
      matches = found.length;
      rows(list, found, p => {
        const b = tab === 'back' && el('button.plain', { type: 'button', 'aria-pressed': kept.has(p.name), 'aria-label': `${kept.has(p.name) ? 'Put back' : 'Leave out'} ${p.name}` }, kept.has(p.name) ? 'Put back' : 'Leave out');
        if (b) b.onclick = () => {
          const next = b.closest('li').nextElementSibling ?? b.closest('li').previousElementSibling, name = next && $('a', next)?.textContent;
          kept.has(p.name) ? kept.delete(p.name) : kept.add(p.name);
          head(); draw();
          ($$('a', list).find(a => a.textContent === name) ?? search).focus({ preventScroll: true });
        };
        return el('li', null, el('span', null, el('a', sample ? null : { href: profile(p.name), target: '_blank', rel: 'noopener noreferrer' }, '@' + p.name),
          el('small', null, p.at ? `${kind.when} ${month(p.at)}` : '', tab === 'renamed' ? `${p.at ? ', ' : ''}probably now @${p.now}` : tab === 'left' && p.youFollow ? `${p.at ? ', ' : ''}you still follow them` : '')), b);
      }, words ? 'No name like that in this list.' : hidden && !found.length ? 'You left everyone out.' : kind.none);
      $('.left-out', result).hidden = !kept.size || tab !== 'back';
      $('.left-out', result).textContent = `${many(kept.size, 'name')} left out. Put them all back`;
    }
    $('.left-out', result).onclick = () => { kept.clear(); head(); draw(); search.focus({ preventScroll: true }); };

    function head() {
      const h = $('h2', result), n = people.back.filter(p => !kept.has(p.name)).length, all = now.following?.list.length;
      const line = $('.sum', result);
      if (change?.conflict && !settled) {
        h.textContent = 'Which file is older?';
        line.textContent = 'The files don’t say, and their dates point both ways.';
      } else if (change?.incomplete && !anyway) {
        h.textContent = 'These files may not be complete.';
        line.textContent = 'Comparing them could name people who still follow you.';
      } else if (change) {
        const left = many(change.left.length, 'person', 'people');
        h.textContent = !change.left.length ? 'Nobody is missing from your followers.' : change.doubt || (change.isGuess && !settled) ? `${left} may have left your followers.` : `${left} ${change.left.length === 1 ? 'is' : 'are'} no longer in your followers.`;
        const more = `${many(change.joined.length, 'person', 'people')} came in the same time.${change.renamed.length ? ` ${many(change.renamed.length, 'person', 'people')} probably changed their username.` : ''}${change.left.length ? ' A missing name can be an unfollow, but also a deleted or renamed account.' : ''}`;
        line.textContent = change.older.madeAt && change.newer.madeAt ? `Between ${day(change.older.madeAt)} and ${day(change.newer.madeAt)}. ${more}`
          : `Going from the older file to the newer one. ${more}`;
      } else if (!trusted) {
        h.textContent = 'This file may not be complete.';
        line.textContent = 'A list made from it could name people who do follow you.';
      } else {
        h.textContent = !all ? 'This file lists nobody you follow.' : !n && people.back.length ? 'You left everyone out.' : n && doubt ? `${many(n, 'person', 'people')} may not follow you back.` : n ? `${many(n, 'person', 'people')} you follow ${n === 1 ? 'doesn’t' : 'don’t'} follow you back.` : 'Everyone you follow is in your followers.';
        line.textContent = `You follow ${num(all)}, and ${num(now.followers.list.length)} follow you${now.madeAt ? `, going by your file from ${day(now.madeAt)}` : ', going by your file'}.`;
      }
      // The bar is the three lists, as wide as they are long
      const parts = ['back', 'both', 'fans'].map(k => k === 'back' ? n : people[k].length), sum = parts.reduce((a, b) => a + b, 0) || 1;
      $$('.split i', result).forEach((i, k) => { i.style.flexGrow = parts[k] / sum; i.hidden = !parts[k]; });
      $('.split', result).hidden = !trusted || !!change;
      $$('button', tabs).forEach(b => { $('b', b).textContent = num(b.dataset.tab === 'back' ? n : people[b.dataset.tab].length); });
    }

    function warnings() {
      const problems = UncLogic.trust(now, shown), text = {
        'cut-by-date': p => `Your oldest follower in this file is from ${month(p.oldestFollower) || 'nowhere'}, but you were following people in ${month(p.oldestFollowing)}. That usually means the date range wasn’t “All time”. Then older followers are missing here and look as if they don’t follow you. If your account really had no followers before that, the list is fine. Your follower number below settles it.`,
        'late-start': p => `Your oldest follower in this file is from ${month(p.oldestFollower)}, but you were following people in ${month(p.oldestFollowing)}. If you didn’t choose “All time” as the date range, older followers are missing and look as if they don’t follow you. Type your follower number below to be sure.`,
        'few-missing': p => `Your profile counts ${many(p.missing, 'follower')} more than this file lists. So up to ${many(p.missing, 'name')} here can be wrong.`,
        'more-than-shown': p => `You typed ${num(p.shown)}, but the file lists ${many(p.inFile, 'follower')}. A few more are normal, because deactivated accounts stay in the file. This many are not, so check the number.`,
        'fewer-than-shown': p => `Your profile counts ${many(p.shown, 'follower')}, but the file lists ${num(p.inFile)}. The missing ones would look as if they don’t follow you.${net === 'instagram' ? ` ${again}“All time” as the date range.` : ' TikTok’s lists can be shorter than the number on your profile.'}`,
        'missing-part': () => 'One part of your follower list is missing. Long lists come in several files (followers_1, followers_2 and so on). Choose the whole ZIP, or all parts together.',
        'mixed-dates': () => 'These files are from different days, so new followers would be compared with an old list. Open one file first, and add the other one below the result.',
        'no-followers': () => 'The file lists people you follow, but not one follower. Either the list is missing, or nobody follows you yet.',
        'no-dates': () => 'This page can’t read the dates in this file, so it can’t tell whether older followers are missing. That happens when the date range wasn’t “All time”. Type your follower number below to be sure, or ask for the file again as JSON.',
        loose: () => 'You chose single files. If there are more follower files next to them (followers_2 and so on), start over and choose all of them, or older followers look as if they don’t follow you.',
        'near-cap': p => `The file lists ${many(p.inFile, 'follower')}. TikTok’s file is said to stop near 10,000, so older followers may be missing here.`,
        unreadable: p => `${many(p.count, 'entry', 'entries')} in the file had no name, usually deleted accounts. They aren’t in these lists.${p.followers ? ` ${many(p.followers, 'of them is a follower', 'of them are followers')}, so as many names here can be wrong.` : ''}`,
      };
      doubt = problems.some(UncLogic.isDoubt);
      trusted = anyway || !problems.some(p => p.blocks);
      held = !!change && ((change.conflict && !settled) || (change.incomplete && !anyway));
      if (change?.conflict && !settled) problems.length = 0;
      else if (change?.incomplete) problems.unshift({ kind: 'unsure' });
      else if (change?.doubt && !problems.length) problems.push({ kind: 'maybe' });
      text.unsure = () => 'One of the two files seems to lack followers. People who still follow you would look as if they left. Open a profile before you decide anything.';
      text.maybe = () => 'The older file may lack a few followers, so some of the new ones may not be new.';
      warn.replaceChildren(...problems.map(p => el('p', null, text[p.kind](p))));
      if (change?.isGuess && !settled) warn.append(el('p', null, `These files don’t say when they were made. The page took the one with ${many(change.older.followers.list.length, 'follower')} as the older one.`), el('button.plain', { type: 'button', onclick: () => join(change.second, true) }, 'It’s the other way round'));
      if (change?.conflict && !settled) warn.append(el('button.plain', { type: 'button', onclick: () => { settled = true; paint(); $('h2', result).focus({ preventScroll: true }); } }, 'That’s right'));
      else if (!trusted || held) warn.append(el('button.button', { type: 'button', onclick: () => { anyway = true; paint(); $('h2', result).focus({ preventScroll: true }); } }, change ? 'Show the lists anyway' : 'Show the list anyway'));
      warn.hidden = !warn.childElementCount;
    }

    function paint() {
      for (const k of Object.keys(kinds)) people[k] = /left|joined|renamed/.test(k) && !change ? [] : kinds[k].people();
      warnings();
      const has = [...(change && !held ? ['left', 'joined', ...(change.renamed.length ? ['renamed'] : [])] : []), ...(both && !(change?.conflict && !settled) && (trusted || !change) ? ['back', 'both', 'fans', ...(now.pending ? ['pending'] : [])] : [])];
      tab = has[0];
      tabs.replaceChildren(...has.map(k => el('button', { type: 'button', 'data-tab': k, 'aria-pressed': k === tab, onclick: () => pick(k) }, el('b'), el('span', null, kinds[k].name))));
      $('.lists', result).hidden = $('.csv', result).hidden = !has.length || (!trusted && !change);
      sort.value = 'old';
      if (change) sort.value = 'new';
      search.value = '';
      head(); draw();
      say($('h2', result).textContent);
    }
    const pick = k => { tab = k; $$('button', tabs).forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === k)); draw(); };
    sort.onchange = draw;
    // Safari can empty a field just after someone comes back to the page, and the list has to follow
    addEventListener('pageshow', e => { if (e.persisted) setTimeout(draw, 100); });
    search.oninput = () => { draw(); clearTimeout(calls); calls = setTimeout(() => say(many(matches, 'name')), 800); };

    const count = $('.count input', result);
    /** "1,240", "1.240", "12.3K" and "1,2 M" */
    const followers = text => {
      const [, n, unit] = /^(\d[\d.,\s]*?)\s*([km])?$/i.exec(text.trim()) ?? [];
      if (!n) return null;
      return unit ? Math.round(parseFloat(n.replace(',', '.')) * (/k/i.test(unit) ? 1e3 : 1e6)) || null : parseInt(n.replace(/\D/g, ''), 10) || null;
    };
    $('.count', result).onsubmit = e => { e.preventDefault(); const number = followers(count.value); if (number) { typed.set(now, shown = number); anyway = false; if (change) change = { ...change, ...compared(change.first, change.second, change.isSwapped) }; } paint(); if (!number) { warn.append(el('p', null, 'Type a number, like 1,240 or 12.3K.')); warn.hidden = false; } else if (trusted && !UncLogic.trust(now, shown).some(p => /shown|few-missing/.test(p.kind))) { const p = el('p.ok', null, `That fits: the file lists ${num(now.followers.list.length)}.`); warn.prepend(p); warn.hidden = false; say(p.textContent); } };

    function take(value, isSample) {
      if (!value.followers || !value.following) {
        const none = !value.followers && !value.following;
        return `This file has no list of ${none ? 'followers' : value.followers ? 'accounts you follow' : 'followers'}. ${again}${tool.dataset.only}.`;
      }
      now = value; change = null; shown = null; anyway = settled = false; both = true; count.value = ''; sample = !!isSample; kept.clear();
      paint();
      show(result, sample);
      $('.second', result).hidden = sample;
    }
    dropArea(box, take, ['followers', 'following', 'pending']);
    dropArea(second, value => {
      if (!value.followers) return 'This file has no list of followers.';
      const c = UncLogic.compare(now, value);
      if (c.sameFile && !c.otherAccount) return 'That’s the same file. Add one from another day.';
      if (value.parts.missingFollowerPart || value.parts.mixedDates) return 'A part of this file’s follower list is missing or from another day. Choose the whole ZIP, or all parts together.';
      if (c.otherAccount) return [`That file is from @${value.owner}, and the first one from @${now.owner}. `, el('button.plain', { type: 'button', onclick: () => join(value) }, 'It’s my account, I changed the name')];
      join(value);
    }, ['followers', 'following', 'pending']);
    function join(value, swap = false) {
      const first = change?.first ?? now, isSwapped = swap && !change.isSwapped;
      change = { ...compared(first, value, isSwapped), first, second: value, isSwapped };
      now = change.newer; both = !!now.following; shown = typed.get(now) ?? null; count.value = shown ? num(shown) : ''; anyway = false; settled = swap;
      $('.second .problem', result).hidden = true;
      $('.second h3', result).textContent = 'Compare with another file';
      paint();
      show(result, false);
    }
    $('.sample', tool).onclick = () => take(sampleFollows(), true);
    $('.csv', result).onclick = () => saveCSV(`${net}-${{ back: 'not-following-back', both: 'mutual', fans: 'you-dont-follow-back', pending: 'open-requests', left: 'left', joined: 'new', renamed: 'renamed' }[tab]}.csv`,
      [['username', 'link', 'date'], ...people[tab].filter(p => tab !== 'back' || !kept.has(p.name)).map(p => [p.name, sample ? '' : profile(p.name), p.at ? new Date(p.at).toISOString().slice(0, 10) : ''])]);
    $('.over', result).onclick = () => location.reload();

    /** Invented names, the same every time. */
    function sampleFollows() {
      const a = ['quiet', 'late', 'paper', 'north', 'salty', 'slow', 'tiny', 'velvet', 'loud', 'lemon'], b = ['toast', 'harbor', 'pigeon', 'mondays', 'cactus', 'radio', 'noodles', 'bicycle'];
      const all = a.flatMap((x, i) => b.map((y, j) => ({ name: `sample.${x}.${y}`, at: Date.UTC(2020, (i * 7 + j * 11) % 80, 1 + (i * j) % 27) })));
      const list = l => ({ list: l, unreadable: 0 });
      return { network: net, owner: null, madeAt: null, counts: {}, parts: {}, followers: list(all.filter((_, i) => i % 3)), following: list(all.filter((_, i) => i % 5 && i % 7)), pending: net === 'instagram' ? list([{ name: 'sample.still.waiting', at: Date.UTC(2024, 4, 2) }]) : null };
    }
  }

  /* ---- How many reposts ---- */
  if (tool.dataset.tool === 'count') {
    const rowsIn = $('#rows'), pace = $('#pace'), out = $('.total'), canvas = $('.dots'), result = $('.result');
    let last = 3, total = 0, since = null, fromFile = false;
    const time = n => {
      const min = Math.round(n * pace.value / 60), h = Math.floor(min / 60);
      return min < 1 ? 'under a minute' : h ? many(h, 'hour') + (min % 60 ? ` ${many(min % 60, 'minute')}` : '') : many(min, 'minute');
    };
    /** One square for each repost, as large as they fit. */
    function squares(g, x, y, w, h, n, ink) {
      n = Math.min(n, 12000);
      if (!n) return;
      let cell = Math.sqrt(w * h / n / 1.25);
      while (Math.floor(w / cell) * Math.floor(h / (cell * 1.25)) < n) cell *= .995;
      cell = Math.min(cell, w / 12);
      const cols = Math.floor(w / cell), gap = Math.max(cell * .1, .4);
      g.fillStyle = ink;
      for (let i = 0; i < n; i++) g.fillRect(x + i % cols * cell, y + Math.floor(i / cols) * cell * 1.25, cell - gap, cell * 1.25 - gap);
    }
    function draw() {
      if (!fromFile) {
        const r = Math.min(20000, Math.max(0, parseInt(rowsIn.value, 10) || 0));
        total = r ? (r - 1) * 3 + last : 0;
      }
      out.textContent = num(total);
      $('.word').textContent = total === 1 ? 'repost' : 'reposts';
      $('.undo-time').textContent = total ? `Undoing ${total === 1 ? 'it' : 'them'} by hand takes ${time(total)}.` : 'Nothing to undo.';
      $('.pace').textContent = `${pace.value} seconds`;
      pace.style.setProperty('--p', (pace.value - pace.min) / (pace.max - pace.min) * 100 + '%');
      const box = canvas.getBoundingClientRect(), k = devicePixelRatio || 1;
      canvas.width = box.width * k; canvas.height = box.height * k;
      const g = canvas.getContext('2d');
      g.scale(k, k);
      squares(g, 0, 0, box.width, box.height, total, '#000');
    }
    rowsIn.oninput = pace.oninput = draw;
    // The number to start with is an example: typing replaces it instead of adding to it
    const example = rowsIn.value;
    let isExample = true;
    rowsIn.placeholder = example;
    rowsIn.addEventListener('focus', () => { if (isExample) rowsIn.value = ''; else rowsIn.select(); });
    rowsIn.addEventListener('input', () => { isExample = false; });
    rowsIn.addEventListener('blur', () => { if (isExample) rowsIn.value = example; });
    $$('.lastrow button').forEach((b, i) => { b.onclick = () => { last = i + 1; $$('.lastrow button').forEach(x => x.setAttribute('aria-pressed', x === b)); draw(); }; });
    $$('.steps2 button').forEach(b => { b.onclick = () => { if (isExample) rowsIn.value = example; isExample = false; rowsIn.value = Math.max(0, (parseInt(rowsIn.value, 10) || 0) + +b.dataset.add); draw(); }; });
    addEventListener('resize', draw);
    draw();

    async function card() {
      await document.fonts.load('660 200px Anybody').catch(() => {});
      const c = el('canvas', { width: 1080, height: 1350 }), g = c.getContext('2d');
      g.fillStyle = '#ffb3e0'; g.fillRect(0, 0, 1080, 1350);
      g.fillStyle = '#000';
      // Setting the font resets the width, so the width is part of it
      let size = 330;
      do { g.font = `semi-condensed 660 ${size -= 6}px Anybody, Arial Black, sans-serif`; } while (g.measureText(num(total)).width > 936);
      g.fillText(num(total), 72 - size * .04, 72 + size * .76);
      let y = 72 + size * .76;
      g.font = 'semi-condensed 660 84px Anybody, Arial Black, sans-serif';
      g.fillText(`${total === 1 ? 'repost' : 'reposts'} on my TikTok${since ? '' : '.'}`, 72, y += 116, 936);
      if (since) g.fillText(`since ${since}.`, 72, y += 92, 936);
      g.font = '500 40px -apple-system, "Segoe UI", Roboto, sans-serif';
      g.fillText(`${time(total)[0].toUpperCase() + time(total).slice(1)} to undo by hand.`, 72, y += 78, 936);
      squares(g, 72, y += 58, 936, 1350 - y - 150, total, '#000');
      g.font = '650 36px -apple-system, "Segoe UI", Roboto, sans-serif';
      g.fillText('uncringed.com/tiktok-repost-counter', 72, 1350 - 62);
      return new Promise(done => c.toBlob(done, 'image/png'));
    }
    $$('.card').forEach(b => { b.onclick = () => share(b.closest('.panel').querySelector('.card-say')); });
    async function share(status) {
      if (!total) { status.textContent = 'Type your number of rows first.'; rowsIn.focus(); return; }
      const file = new File([await card()], 'my-tiktok-reposts.png', { type: 'image/png' });
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') save(file.name, file); }
      } else { save(file.name, file); status.textContent = 'Saved as my-tiktok-reposts.png.'; }
    }

    function chart(months) {
      // More than four years of months get too thin to read, so then a bar is a year
      const yearly = months.length > 48, bars = yearly ? Object.entries(Object.groupBy?.(months, m => m.key.slice(0, 4)) ?? months.reduce((all, m) => ({ ...all, [m.key.slice(0, 4)]: [...all[m.key.slice(0, 4)] ?? [], m] }), {}))
        .map(([key, list]) => ({ key, name: key, count: list.reduce((a, m) => a + m.count, 0) }))
        : months.map(m => ({ ...m, name: month(Date.UTC(m.key.slice(0, 4), m.key.slice(5) - 1)) }));
      const most = Math.max(...bars.map(b => b.count)), peak = bars.findIndex(b => b.count === most), tip = $('.tip', result), plot = $('.bars', result);
      $('.chart h3', result).textContent = yearly ? 'Your reposts by year' : 'Your reposts by month';
      const point = b => { tip.textContent = `${b.name}: ${many(b.count, 'repost')}`; };
      point(bars[peak]);
      plot.replaceChildren(...bars.map((b, i) => el('span', { onpointerenter: () => point(b), onpointerdown: () => point(b) }, i === peak && el('b', { style: `--h:${b.count / most * 100}%` }, num(b.count)), el('i', { style: `height:${b.count / most * 100}%` }))));
      plot.onpointerleave = () => point(bars[peak]);
      plot.classList.toggle('late', peak > bars.length * .8);
      $('.ends', result).replaceChildren(el('span', null, bars[0].name), bars.length > 1 && el('span', null, bars.at(-1).name));
      $('.chart tbody', result).replaceChildren(...bars.map(b => el('tr', null, el('th', { scope: 'row' }, b.name), el('td', null, num(b.count)))));
    }

    let visible = [];
    function take(value, sample) {
      if (!value.reposts) return value.failed?.includes('reposts') ? 'The file has a list of reposts, but this page couldn’t read it. Use the rows on your profile instead.'
        : 'This file has no list of reposts. Older files don’t, and some newer ones may not. That doesn’t mean you have none: count the rows on your profile instead.';
      if (!value.reposts.length) return 'The list of reposts in this file is empty. If your profile still shows some, count the rows instead.';
      const reposts = [...value.reposts].sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
      const s = UncLogic.repostStats(reposts);
      fromFile = true; total = s.total; since = s.first ? day(s.first, { year: 'numeric' }) : null;
      draw();
      $('h2', result).textContent = `${many(s.total, 'repost')}${s.first ? ` since ${day(s.first, { month: 'long', year: 'numeric' })}` : ''}.`;
      const fact = (value, name) => value && el('p', null, el('b', null, value), name);
      $('.facts', result).replaceChildren(...[fact(num(s.thisYear), 'this year'), s.first && fact(day(s.first), 'your oldest one here'), s.busiestDay?.count > 1 && fact(`${day(Date.parse(s.busiestDay.day))}`, `your busiest day, with ${num(s.busiestDay.count)}`),
        s.total > s.unique && fact(num(s.total - s.unique), 'listed more than once')].filter(Boolean));
      $('.chart', result).hidden = !s.months.length;
      if (s.months.length) chart(s.months);
      const yearOf = r => new Date(r.at).getUTCFullYear();
      const years = [...new Set(reposts.filter(r => r.at).map(yearOf))], pick = $('select', result);
      pick.replaceChildren(el('option', { value: '' }, 'All years'), ...years.map(y => el('option', { value: y }, y)));
      const cutoff = $('#cutoff'), reset = $('.reset', result), csv = $('.csv', result);
      const list = () => {
        // Date inputs represent UTC midnight. A partial date must never silently include every row.
        const filtered = !!pick.value || !!cutoff.value;
        reset.hidden = !filtered && !cutoff.validity.badInput;
        csv.hidden = !!sample;
        if (!cutoff.validity.valid) {
          visible = [];
          $('.matches', result).textContent = 'Finish entering the date or clear it.';
          $('.list', result).replaceChildren();
          csv.disabled = true;
          return;
        }
        visible = filtered ? reposts.filter(r => r.at && (!pick.value || yearOf(r) === +pick.value)
          && (!cutoff.value || r.at < cutoff.valueAsNumber)) : reposts;
        const note = filtered && s.undated ? ` ${num(s.undated)} without dates left out.` : '';
        $('.matches', result).textContent = `${num(visible.length)} of ${many(s.total, 'entry', 'entries')}.${note}`;
        csv.textContent = filtered ? 'Save matching entries as a spreadsheet' : 'Save as a spreadsheet';
        csv.disabled = !visible.length;
        rows($('.list', result), visible,
          r => el('li', null, el('span', null, r.link && !sample ? el('a', { href: r.link, target: '_blank', rel: 'noopener noreferrer' }, 'Open the video') : sample ? 'A made-up video' : 'No link in the file', el('small', null, r.at ? `Reposted ${day(r.at)}` : 'No date'))), 'No entries match those dates.');
      };
      cutoff.value = '';
      reset.onclick = () => { pick.value = cutoff.value = ''; list(); pick.focus({ preventScroll: true }); };
      pick.onchange = cutoff.oninput = list;
      list();
      $('.by-hand', result).textContent = `Undoing them by hand takes ${time(total)}, at ${pace.value} seconds each.`;
      show(result, sample);
      say($('h2', result).textContent);
    }
    dropArea($('.drop', tool), v => take(v), ['reposts']);
    $('.csv', result).onclick = () => {
      if (visible.length) saveCSV('tiktok-reposts.csv', [['date', 'link'], ...visible.map(r => [r.at ? new Date(r.at).toISOString().slice(0, 10) : '', r.link ?? ''])]);
    };
    $('.over', result).onclick = () => location.reload();
    $('.sample', tool).onclick = () => {
      const list = [];
      for (let m = 0; m < 31; m++) for (let i = 0; i < Math.round(9 + 8 * Math.sin(m / 3) + (m * 7) % 11 + (m === 19 ? 34 : 0)); i++) list.push({ at: Date.UTC(2024, 5 + m, 1 + (i * 5) % 27), link: `https://www.tiktok.com/sample/${m}-${i}` });
      take({ reposts: list }, true);
    };
  }

  /* ---- Words worth a second look ---- */
  if (tool.dataset.tool === 'check') {
    const box = $('#words'), under = $('.under'), hint = $('.verdict'), result = $('.result'), chips = $('.chips', result), year = $('select', result), list = $('.list', result);
    const titles = Object.fromEntries($$('[data-topic]').map(b => [b.dataset.topic, b.textContent]));
    const off = new Set(['politics']);

    /** The text again, with the found words marked. */
    function marked(text, hits) {
      const out = []; let at = 0;
      for (const hit of hits.flatMap(h => [h, ...(h.again ?? [])]).sort((a, b) => a.start - b.start)) {
        if (hit.start < at) continue;
        out.push(text.slice(at, hit.start), el('mark', null, text.slice(hit.start, hit.end)));
        at = hit.end;
      }
      return [...out, text.slice(at)];
    }
    const quoted = hits => [...new Set(hits.map(h => `“${h.words}”`))].join(', ');
    const names = hits => { const t = [...new Set(hits.map(h => titles[h.topic].toLowerCase()))]; return t.length > 1 ? `${t.slice(0, -1).join(', ')} and ${t.at(-1)}` : t[0]; };

    let turn = 0;
    async function live() {
      const mine = ++turn, text = box.value;
      under.replaceChildren(text + '\n');
      if (!text.trim()) { hint.textContent = 'Paste a bio, a caption or a few comments.'; return; }
      // Line by line, because someone may paste comments in two languages
      const lines = text.split('\n'), { value } = await work({ job: 'check', texts: lines });
      if (mine !== turn || !value) return;
      let at = 0, unread = 0; const hits = [];
      lines.forEach((line, i) => {
        if (value[i].readable) hits.push(...value[i].hits.filter(h => !off.has(h.topic)).map(h => ({ ...h, start: h.start + at, end: h.end + at, again: h.again?.map(a => ({ start: a.start + at, end: a.end + at })) })));
        else if (line.trim()) unread++;
        at += line.length + 1;
      });
      under.replaceChildren(...marked(text, hits), '\n');
      const other = unread ? ` ${lines.length > 1 ? many(unread, 'line') + (unread === 1 ? ' isn’t' : ' aren’t') : 'This isn’t'} in English, so this page can’t judge ${unread > 1 ? 'them' : 'it'}.` : '';
      hint.textContent = hits.length ? `Worth a second look: ${quoted(hits)} (${names(hits)}).${other}` : unread ? other.trim() : 'No word from the list. That isn’t the same as harmless: it can’t read tone or jokes.';
    }
    // Spoken once the typing stops, not at every letter
    let calls;
    box.oninput = () => { live(); clearTimeout(calls); calls = setTimeout(() => say(hint.textContent), 1000); };
    box.onscroll = () => { under.scrollTop = box.scrollTop; };
    $('.clear').onclick = () => { box.value = ''; live(); box.focus(); };
    live();

    let found = [], all = 0, unread = 0, chosen = '', done = new Set(), sample = false;
    const visible = () => found.map(f => ({ ...f, hits: f.hits.filter(h => !off.has(h.topic)) })).filter(f => f.hits.length);
    function head() {
      const seen = visible(), open = seen.filter(f => !done.has(f.id)).length;
      const read = all - unread;
      $('h2', result).textContent = seen.length ? `${num(seen.length)} of ${num(read)} ${seen.length === 1 ? 'is' : 'are'} worth a second look.` : read ? `No word from the list in ${many(read, 'text')}.` : 'Nothing here is in English.';
      $('.find', result).hidden = !found.length;
      $('.print', result).hidden = !seen.length;
      $('.sum', result).textContent = [done.size ? `${num(done.size)} dealt with, ${num(open)} to go.` : '', unread ? `${many(unread, 'text')} ${unread === 1 ? 'isn’t' : 'aren’t'} in English and ${unread === 1 ? 'wasn’t' : 'weren’t'} checked.` : '',
        seen.length ? 'You decide what stays.' : 'This can miss things. It reads words, not tone, pictures or video.'].filter(Boolean).join(' ');
      const count = t => found.filter(f => f.hits.some(h => h.topic === t)).length;
      chips.replaceChildren(el('button', { type: 'button', 'aria-pressed': !chosen, onclick: () => choose('') }, `All ${num(seen.length)}`),
        ...Object.keys(titles).filter(t => count(t)).map(t => off.has(t) ? el('button', { type: 'button', 'aria-pressed': false, onclick: () => { off.delete(t); choose(t); } }, `Also look for ${titles[t].toLowerCase()}`)
          : el('button', { type: 'button', 'aria-pressed': chosen === t, onclick: () => choose(t) }, `${titles[t]} ${num(count(t))}`)));
    }
    const choose = t => { chosen = t; head(); draw(); $('[aria-pressed=true]', chips)?.focus({ preventScroll: true }); };
    const current = () => visible().filter(f => (!chosen || f.hits.some(h => h.topic === chosen)) && (!year.value || day(f.at, { year: 'numeric' }) === year.value));
    function draw() {
      rows(list, current(), f => {
        const b = el('button.plain', { type: 'button', 'aria-pressed': done.has(f.id) }, 'Dealt with');
        const li = el('li.words', null, el('span', null, el('q', null, marked(f.text, f.hits)),
          el('small', null, [f.kind, f.at && day(f.at), names(f.hits)].filter(Boolean).join(', '), f.link && !sample ? [' ', el('a', { href: f.link, target: '_blank', rel: 'noopener noreferrer' }, 'Open the post')] : null)), b);
        li.classList.toggle('is-done', done.has(f.id));
        b.onclick = () => { const on = !done.has(f.id); on ? done.add(f.id) : done.delete(f.id); b.setAttribute('aria-pressed', on); li.classList.toggle('is-done', on); head(); };
        return li;
      }, found.length ? 'Nothing here.' : '');
    }
    year.onchange = draw;

    async function judge(texts, isSample) {
      const { value } = await work({ job: 'check', texts: texts.map(t => t.text) });
      if (!value) return 'This page couldn’t check those texts. Please tell us, without sending the file.';
      sample = !!isSample; all = texts.length; done = new Set(); chosen = ''; unread = value.filter(v => !v.readable).length;
      found = texts.map((t, id) => ({ ...t, id, hits: value[id].hits ?? [] })).filter(f => f.hits.length).sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
      const years = [...new Set(found.filter(f => f.at).map(f => day(f.at, { year: 'numeric' })))];
      year.replaceChildren(el('option', { value: '' }, 'All years'), ...years.map(y => el('option', { value: y }, y)));
      head(); draw();
      $('.csv', result).hidden = !found.length;
      show(result, sample);
      say($('h2', result).textContent);
    }
    const problem = $('.drop .problem', tool);
    dropArea($('.drop', tool), value => {
      const missing = ['comments', 'captions'].filter(k => value.failed?.includes(k));
      const texts = [...(value.comments ?? []).map(t => ({ ...t, kind: 'Comment' })), ...(value.captions ?? []).map(t => ({ ...t, kind: 'Your post' })), ...(value.bio ? [{ text: value.bio, at: null, link: null, kind: 'Your bio' }] : [])];
      if (missing.length) return `This page couldn’t read the ${missing.join(' and ')} in this file, so it gives no result.`;
      if (!texts.length) return `This file has no comments or captions of yours. ${again}${tool.dataset.only}.`;
      judge(texts).then(wrong => { if (wrong) { problem.textContent = wrong; problem.hidden = false; } });
      const gaps = [!value.comments && 'This file has no list of your comments.', !value.captions && 'This file has no captions of your posts.', value.parts.missingCommentPart && 'One part of your comments is missing. Choose the whole ZIP, or all parts together.'].filter(Boolean);
      const skipped = (value.skipped?.comments ?? 0) + (value.skipped?.captions ?? 0);
      $('.warn', result).hidden = !skipped && !gaps.length;
      $('.warn', result).replaceChildren(...[...gaps, skipped && `${many(skipped, 'text')} in the file couldn’t be read and ${skipped === 1 ? 'wasn’t' : 'weren’t'} checked.`].filter(Boolean).map(t => el('p', null, t)));
    }, ['comments', 'captions', 'bio']);
    $('.sample', tool).onclick = () => { $('.warn', result).hidden = true; judge(JSON.parse($('.sample', tool).dataset.texts).map(([text, at]) => ({ text, at: Date.parse(at), link: null, kind: 'Comment' })), true); };
    $('.csv', result).onclick = () => saveCSV('worth-a-second-look.csv', [['type', 'date', 'text', 'words', 'reason', 'link', 'dealt with'], ...current().map(f => [f.kind, f.at ? new Date(f.at).toISOString().slice(0, 10) : '', f.text, f.hits.map(h => h.words).join('; '), names(f.hits), f.link ?? '', done.has(f.id) ? 'yes' : ''])]);
    $('.print', result).onclick = () => print();
    addEventListener('beforeprint', () => list.showAll?.());
    $('.over', result).onclick = () => location.reload();
  }
})();
