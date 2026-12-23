/**
 * מפענח מינימלי לפורמט transit-json (כך Cemento שומר מפות עזר במטמון הדפדפן).
 * תומך במה שמופיע בייצוא: מפות ("^ "), תגיות ("~#tag"), מטמון מפתחות ("^0", "^1A"),
 * ו-Immutable.js: iM / iOM (מפה), iR (רשומה: מחזירים את v), iL / iS / iOS (רשימה).
 */

const ESC = '~';
const SUB = '^';
const MAP_MARK = '^ ';
const BASE = 44;
const CACHE_LIMIT = BASE * BASE;

function cacheCode(i) {
  if (i < BASE) return SUB + String.fromCharCode(i + 48);
  return SUB + String.fromCharCode(Math.floor(i / BASE) + 48) + String.fromCharCode((i % BASE) + 48);
}

function isCacheable(s, asKey) {
  if (s.length <= 3) return false;
  if (asKey) return true;
  return s.startsWith('~#') || s.startsWith('~$') || s.startsWith('~:');
}

function decodeTransit(input) {
  const raw = typeof input === 'string' ? JSON.parse(input) : input;
  const byCode = new Map();
  let next = 0;

  function remember(s) {
    if (next >= CACHE_LIMIT) {
      byCode.clear();
      next = 0;
    }
    byCode.set(cacheCode(next), s);
    next += 1;
  }

  /** מחזיר את המחרוזת הגולמית (לפני פענוח בריחה) ומנהל את המטמון. */
  function rawString(s, asKey) {
    if (s.length > 1 && s[0] === SUB && s !== MAP_MARK) {
      if (byCode.has(s)) return byCode.get(s);
    }
    if (isCacheable(s, asKey)) remember(s);
    return s;
  }

  function scalar(s) {
    if (s.length > 1 && s[0] === ESC) {
      const c = s[1];
      if (c === ESC || c === SUB || c === '`') return s.slice(1);
      if (c === ':' || c === '$') return s.slice(2);
      if (c === 'i' || c === 'n') return Number(s.slice(2));
      if (c === 'd') return Number(s.slice(2));
      if (c === 'm') return Number(s.slice(2));
      if (c === 't') return s.slice(2);
      if (c === 'u') return s.slice(2);
      if (c === '_') return null;
      if (c === '?') return s[2] === 't';
    }
    return s;
  }

  function tagged(tag, value) {
    switch (tag) {
      case 'iM':
      case 'iOM':
      case 'map':
      case 'cmap': {
        const out = {};
        if (Array.isArray(value) && value[0] !== MAP_MARK) {
          // הערך כבר פוענח כרשימה של מפתח/ערך לסירוגין
          for (let i = 0; i < value.length; i += 2) out[String(value[i])] = value[i + 1];
          return out;
        }
        return value;
      }
      case 'iR':
        return value && typeof value === 'object' && 'v' in value ? value.v : value;
      default:
        return value;
    }
  }

  function read(node, asKey = false) {
    if (typeof node === 'string') return scalar(rawString(node, asKey));
    if (!Array.isArray(node)) {
      if (node && typeof node === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(node)) out[String(read(k, true))] = read(v);
        return out;
      }
      return node;
    }
    if (node.length === 0) return [];
    if (node[0] === MAP_MARK) {
      const out = {};
      for (let i = 1; i < node.length; i += 2) {
        const k = read(node[i], true);
        out[String(k)] = read(node[i + 1]);
      }
      return out;
    }
    if (node.length === 2 && typeof node[0] === 'string') {
      const head = rawString(node[0], false);
      if (head.startsWith('~#')) return tagged(head.slice(2), read(node[1]));
      // לא תגית: מחזירים את הראש כמחרוזת רגילה ומפענחים את השאר
      return [scalar(head), read(node[1])];
    }
    return node.map((x) => read(x));
  }

  return read(raw);
}

module.exports = { decodeTransit, cacheCode };
