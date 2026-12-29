// What the tools work out from a file that reader.js has read. No DOM, no network.
(() => {
'use strict';

const DAY = 864e5;
const people = (list) => list?.list ?? [];
const idsOf = (list) => new Set(people(list).map((person) => person.name.toLowerCase()));
const without = (list, ids) => people(list).filter((person) => !ids.has(person.name.toLowerCase()));
const only = (list, ids) => people(list).filter((person) => ids.has(person.name.toLowerCase()));
const byDate = (list, direction) => list.map(({ name, at }) => ({ name, at }))
  .sort((a, b) => (a.at === null) - (b.at === null) || direction * (a.at - b.at));
/** Oldest or newest date, without spreading a long list into arguments. */
const edge = (list, better) => people(list).reduce((best, { at }) => (at !== null && (best === null || better(at, best)) ? at : best), null);
const oldest = (list) => edge(list, (a, b) => a < b);
const newest = (list) => edge(list, (a, b) => a > b);

/** Ask trust() first: a list of followers that isn't whole names people who do follow. */
function notBack(result) {
  return result.followers && result.following ? byDate(without(result.following, idsOf(result.followers)), 1) : [];
}

function fans(result) {
  return result.followers && result.following ? byDate(without(result.followers, idsOf(result.following)), -1) : [];
}

function mutual(result) {
  return result.followers && result.following ? byDate(only(result.followers, idsOf(result.following)), -1) : [];
}

/** `blocks` marks what makes the list of people who don't follow back wrong, and not only a little uncertain. */
function trust(result, shownFollowers = null) {
  const { followers, following } = result;
  const problems = [];
  if (result.parts?.missingFollowerPart) problems.push({ kind: 'missing-part', blocks: true });
  if (result.parts?.mixedDates) problems.push({ kind: 'mixed-dates', blocks: true });
  if (followers) {
    const inFile = followers.list.length;
    // A typed number may add doubt, but it can't take away the doubt that the file's own number raises.
    const own = result.counts?.followers ?? null;
    const shown = shownFollowers > 0 ? Math.max(Number(shownFollowers), own ?? 0) : own;
    const extra = shownFollowers > 0 ? inFile - Number(shownFollowers) : 0;
    // A few missing are normal: TikTok leaves out hidden and deleted accounts and up to the last 48 hours, and a profile
    // rounds its number ("12.3K"). 3 % covers that, and up to 5 people on small accounts, but not more than a tenth of
    // them. Above it, too many of those who "don't follow back" would simply not be in the file. Entries without a name
    // are there, so they aren't missing.
    const missing = shown === null ? 0 : shown - inFile - followers.unreadable;
    const allowed = Math.max(1, Math.min(5, shown * 0.1), shown * 0.03);
    const isShort = missing > allowed;
    // A number that fits proves that the list is whole, whatever its dates look like. One far below the list proves nothing:
    // it is a typing mistake, or belongs to something else. A little below is normal, because deactivated accounts stay in the file.
    const isWhole = shown !== null && !isShort && -missing <= Math.max(allowed, shown * 0.1);

    // A date range shortens the followers but not the people followed. Accounts that waited half a year for their first
    // follower look the same, so the page still offers the list. Even one follower counts: a short range leaves only a few.
    // A file with a date shows it sooner: then the first follower came just inside the last year, but not the first follow.
    const dated = (list) => people(list).filter((person) => person.at !== null).length;
    if (inFile + followers.unreadable === 0 && people(following).length && !isWhole) {
      problems.push({ kind: 'no-followers', blocks: true });
    } else if (result.network === 'instagram' && !isWhole && dated(following) >= 3 && dated(followers)) {
      const [oldestFollower, oldestFollowing] = [oldest(followers), oldest(following)];
      const gap = oldestFollower - oldestFollowing;
      const lastYear = result.madeAt && oldestFollower > result.madeAt - 368 * DAY && oldestFollowing < result.madeAt - 372 * DAY;
      if (gap > 180 * DAY || (lastYear && gap > 30 * DAY)) problems.push({ kind: 'cut-by-date', blocks: true, oldestFollower, oldestFollowing });
      // Most new accounts get a follower within weeks. A gap of a few months is common enough to show the names, but not as a fact.
      else if (gap > 90 * DAY) problems.push({ kind: 'late-start', blocks: false, oldestFollower, oldestFollowing });
    } else if (result.network === 'instagram' && !isWhole && inFile && people(following).length >= 3 && !(dated(following) && dated(followers))) {
      // HTML files carry dates in the user's language, and not every language can be read. Then a date range can't be seen.
      problems.push({ kind: 'no-dates', blocks: false });
    }
    if (result.parts?.loose && !isWhole) problems.push({ kind: 'loose', blocks: false });

    if (isShort && inFile > 0) {
      problems.push({ kind: 'fewer-than-shown', blocks: true, inFile, shown });
    } else if (extra > Math.max(1, Number(shownFollowers) * 0.25)) {
      problems.push({ kind: 'more-than-shown', blocks: false, inFile, shown: Number(shownFollowers) });
    } else if (missing > 0 && inFile > 0) {
      problems.push({ kind: 'few-missing', blocks: false, missing });
    } else if (result.network === 'tiktok' && inFile >= 9900 && inFile <= 10100 && !(shown !== null && shown <= 10100)) {
      // TikTok is said to stop at about the newest 10,000. A profile that shows as many proves that nobody was cut off.
      problems.push({ kind: 'near-cap', blocks: false, inFile });
    }
  }
  const count = (followers?.unreadable ?? 0) + (following?.unreadable ?? 0);
  if (count) problems.push({ kind: 'unreadable', blocks: false, count, followers: followers?.unreadable ?? 0 });
  return problems;
}

/** The number on the profile fits this file, so nobody is missing because of a date range. */
const isProven = (result, shown) => (shown > 0 || result.counts?.followers > 0) && !trust(result, shown).some((problem) => problem.blocks || problem.kind === 'more-than-shown');

/** Someone who comes and someone who goes with the same follow time is one account with a new username. */
function pairRenamed(left, joined) {
  const once = (list) => {
    const byTime = new Map();
    for (const person of list) if (person.at !== null) byTime.set(person.at, byTime.has(person.at) ? null : person);
    return byTime;
  };
  const [gone, came] = [once(left), once(joined)];
  return left.filter((person) => gone.get(person.at) === person && came.get(person.at)).map((person) => ({ ...person, now: came.get(person.at).name }));
}

/** What makes a name in the results uncertain. Nameless accounts only matter among the followers. */
const isDoubt = (problem) => problem.kind !== 'unreadable' || problem.followers > 0;

/** The latest date in a file: it can't have been made before that. */
const lastSign = (result) => Math.max(newest(result.followers) ?? 0, newest(result.following) ?? 0);

/** Everyone who is missing followed before the first person in the other file: that is a date range, not people leaving. */
function looksCut(missing, list) {
  const first = oldest(list);
  return first !== null && missing.length > 1 && missing.every((person) => person.at !== null && person.at < first);
}

const sameNames = (a, b) => {
  if (!a || !b) return !a === !b;
  const ids = idsOf(b);
  return a.list.length === b.list.length && a.list.every((person) => ids.has(person.name.toLowerCase()));
};

/**
 * `isGuess`: the files don't say which one is older. Then the visitor can swap them.
 * `incomplete`: a list is probably not whole, so the names must not be shown as people who left. `doubt`: a few may be wrong.
 * `conflict`: the device's dates and the dates inside point to different orders, so the visitor has to say which one is older.
 * `shown` holds the follower number on the profile for a and for b, where the visitor typed one.
 */
function compare(a, b, swapped = false, shown = []) {
  // Without a date inside, the newest follower says little: that person may be the one who left. The device's own date is better.
  const isDated = Boolean(a.madeAt && b.madeAt);
  const conflict = !isDated && ((a.modified ?? 0) - (b.modified ?? 0)) * (lastSign(a) - lastSign(b)) < 0;
  const order = (isDated && a.madeAt - b.madeAt) || (a.modified ?? 0) - (b.modified ?? 0) || lastSign(a) - lastSign(b);
  const [older, newer] = (swapped ? order > 0 : order <= 0) ? [a, b] : [b, a];
  const sameFile = (a.madeAt ?? null) === (b.madeAt ?? null) && sameNames(a.followers, b.followers) && sameNames(a.following, b.following);
  const comparable = older.followers && newer.followers;
  const followed = newer.following ?? older.following;
  const ids = idsOf(followed);
  let left = comparable ? byDate(without(older.followers, idsOf(newer.followers)), -1)
    .map((person) => ({ ...person, youFollow: followed ? ids.has(person.name.toLowerCase()) : null })) : [];
  let joined = comparable ? byDate(without(newer.followers, idsOf(older.followers)), -1) : [];
  const otherAccount = a.network !== b.network || Boolean(a.owner && b.owner && a.owner.toLowerCase() !== b.owner.toLowerCase());
  const renamed = pairRenamed(left, joined);
  const [before, after] = [new Set(renamed.map((person) => person.name)), new Set(renamed.map((person) => person.now))];
  left = left.filter((person) => !before.has(person.name));
  joined = joined.filter((person) => !after.has(person.name));
  const [shownOlder, shownNewer] = older === a ? shown : [shown[1], shown[0]];
  // Two files that start with the same follower were cut by the same date or not at all. So a proof for one counts for both.
  const sameStart = oldest(older.followers) !== null && oldest(older.followers) === oldest(newer.followers);
  const problemsOf = (result, number, other, otherNumber) => trust(result, number)
    .filter((problem) => !(/^(cut-by-date|late-start)$/.test(problem.kind) && sameStart && isProven(other, otherNumber)));
  const problems = [...problemsOf(older, shownOlder, newer, shownNewer), ...problemsOf(newer, shownNewer, older, shownOlder)];
  const incomplete = !comparable || (order === 0 && !sameFile) || problems.some((problem) => problem.blocks || problem.kind === 'near-cap')
    || looksCut(left, newer.followers) || looksCut(joined, older.followers);
  return { older, newer, left, joined, renamed, conflict, incomplete, doubt: incomplete || problems.some(isDoubt), unsure: incomplete || otherAccount, sameFile, otherAccount, isGuess: !isDated };
}

/** The same video has two kinds of address on TikTok, but only one number. */
const videoID = (link) => /\/(?:video|photo)\/(\d{10,})/.exec(link)?.[1] ?? link;

/** All days and months are in UTC, as in the file. */
function repostStats(reposts, now = Date.now()) {
  const links = new Set();
  const days = new Map();
  const months = new Map();
  let withoutLink = 0;
  let [first, last, thisYear, undated] = [null, null, 0, 0];
  const add = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);
  const year = new Date(now).getUTCFullYear();
  for (const { link, at } of reposts ?? []) {
    if (link) links.add(videoID(link)); else withoutLink++;
    if (!Number.isFinite(at) || at <= 0 || at > now + 2 * DAY) { undated++; continue; }
    first = first === null ? at : Math.min(first, at);
    last = last === null ? at : Math.max(last, at);
    const day = new Date(at).toISOString().slice(0, 10);
    if (Number(day.slice(0, 4)) === year) thisYear++;
    add(days, day);
    add(months, day.slice(0, 7));
  }
  let busiestDay = null;
  for (const [day, count] of days) {
    if (!busiestDay || count > busiestDay.count || (count === busiestDay.count && day > busiestDay.day)) busiestDay = { day, count };
  }
  const allMonths = [];
  if (first !== null) {
    const end = new Date(last).toISOString().slice(0, 7);
    for (const date = new Date(new Date(first).toISOString().slice(0, 7)); ; date.setUTCMonth(date.getUTCMonth() + 1)) {
      const key = date.toISOString().slice(0, 7);
      allMonths.push({ key, count: months.get(key) ?? 0 });
      if (key >= end) break;
    }
  }
  return { total: reposts?.length ?? 0, unique: links.size + withoutLink, first, last, thisYear, months: allMonths, busiestDay, undated };
}

/** Rows are lists of values. Text that a spreadsheet would run as a formula gets an apostrophe in front. */
function csv(rows) {
  const cell = (value) => {
    let text = value === null || value === undefined ? '' : String(value);
    if (typeof value === 'string' && /^\s*[=+\-@＝＋－＠]|^[\t\r\n]/.test(text)) text = `'${text}`;
    return /[",;\t\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return rows.map((row) => `${row.map(cell).join(',')}\r\n`).join('');
}

globalThis.UncLogic = { notBack, fans, mutual, trust, isDoubt, compare, repostStats, csv };
})();
