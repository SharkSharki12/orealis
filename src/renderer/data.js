// Données de base, stockage et utilitaires de temps
const WORLD_W = 40000, WORLD_H = 20000;
const EPOCH_1880 = Date.UTC(1880, 0, 1, 0, 0, 0);

const TERRAINS = [
  { id: 'ocean',    name: 'Océan',            color: '#1f4f8a' },
  { id: 'mer',      name: 'Mer peu profonde', color: '#3d7fc0' },
  { id: 'lac',      name: 'Lac / fleuve',     color: '#5aa6dc' },
  { id: 'plaine',   name: 'Plaine',           color: '#8fbf5a' },
  { id: 'prairie',  name: 'Prairie',          color: '#b5cf6b' },
  { id: 'foret',    name: 'Forêt',            color: '#3f7f3a' },
  { id: 'jungle',   name: 'Jungle',           color: '#1f5e2c' },
  { id: 'marais',   name: 'Marais',           color: '#5f7d4e' },
  { id: 'colline',  name: 'Collines',         color: '#a89a5c' },
  { id: 'montagne', name: 'Montagne',         color: '#8a7560' },
  { id: 'sommet',   name: 'Haute montagne',   color: '#d9d4cc' },
  { id: 'desert',   name: 'Désert',           color: '#e3c27a' },
  { id: 'steppe',   name: 'Steppe',           color: '#c8b27a' },
  { id: 'savane',   name: 'Savane',           color: '#cdb259' },
  { id: 'toundra',  name: 'Toundra',          color: '#9fae9c' },
  { id: 'glace',    name: 'Glace / banquise', color: '#eef5fb' },
  { id: 'volcan',   name: 'Volcan',           color: '#5a3a33' },
  { id: 'urbain',   name: 'Zone urbaine',     color: '#9a8f8f' }
];

const BUILD_COLORS = ['#ffffff', '#111111', '#e8be62', '#e0605a', '#5aa2e8', '#4fc28a', '#b07be0', '#ff9f43', '#7a5a3a', '#9aa4b5', '#ff6fb1', '#2ec4c4'];

const GOVERNMENTS = ['Monarchie absolue', 'Monarchie constitutionnelle', 'Empire', 'République parlementaire', 'République présidentielle', 'République fédérale', 'Dictature militaire', 'Théocratie', 'État communiste', 'Confédération', 'Cité-État', 'Protectorat', 'Colonie', 'Junte', 'Sultanat', 'Principauté', 'Tribu / chefferie'];
const IDEOLOGIES = ['Conservatisme', 'Libéralisme', 'Socialisme', 'Communisme', 'Nationalisme', 'Monarchisme', 'Anarchisme', 'Fascisme', 'Centrisme', 'Écologisme', 'Théocratisme', 'Impérialisme'];
const EMBLEMS = ['', '★', '☀', '☾', '✚', '⚜', '♛', '⚔', '❂', '✦', '⚓', '❀', '☘', '♜', '⛨', '✠', '☯', '🦅', '🦁', '🐉'];
const FLAG_PATTERNS = ['solid', 'tri-v', 'tri-h', 'bi-h', 'bi-v', 'nordic', 'cross', 'saltire', 'canton', 'diag', 'border', 'circle'];
const MARKER_TYPES = [
  { id: 'capital', name: 'Capitale', icon: '★' },
  { id: 'city', name: 'Ville', icon: '●' },
  { id: 'town', name: 'Village', icon: '•' },
  { id: 'port', name: 'Port', icon: '⚓' },
  { id: 'fort', name: 'Fort / base', icon: '⛨' },
  { id: 'mine', name: 'Mine / ressource', icon: '⛏' },
  { id: 'wonder', name: 'Monument', icon: '♜' },
  { id: 'battle', name: 'Bataille', icon: '⚔' }
];

function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }

function hashPwd(str) { // hachage local (cyrb53) — suffisant pour un monde RP hors-ligne
  let h1 = 0xdeadbeef ^ 7, h2 = 0x41c6ce57 ^ 7;
  for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

function newCountry(name, color) {
  return {
    id: uid(), name, official: 'Royaume de ' + name, color: color || '#c0392b',
    flag: { pattern: 'tri-v', colors: [color || '#c0392b', '#f4f1e8', '#1f3d7a'], emblem: '', emblemColor: '#e8be62', image: '' },
    capital: '', government: 'Monarchie constitutionnelle', ideology: 'Conservatisme', leader: '', leaderTitle: 'Roi',
    population: 5000000, area: 0, currency: '', currencyCode: '', language: '', religion: '', motto: '', anthem: '', demonym: '',
    utcOffset: 0, founded: '1880',
    gdp: 2000, taxRate: 20, treasury: 50, debt: 0, inflation: 2,
    budget: { army: 25, education: 15, health: 10, infra: 20, admin: 15, research: 15 },
    army: 50000, navy: 20, airforce: 0, conscription: false,
    stability: 70, approval: 60, literacy: 30, industry: 25,
    relations: '', description: ''
  };
}

// ---- Temps ----
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const pad = (n) => String(n).padStart(2, '0');
function fmtDate(ms, withDay) {
  const d = new Date(ms);
  const day = d.getUTCDate();
  const s = (day === 1 ? '1er' : day) + ' ' + MOIS[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
  return withDay ? JOURS[d.getUTCDay()] + ' ' + s : s;
}
function fmtTime(ms, sec = true) { const d = new Date(ms); return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + (sec ? ':' + pad(d.getUTCSeconds()) : ''); }
function fmtOffset(o) { const s = o >= 0 ? '+' : '−'; const a = Math.abs(o); const h = Math.floor(a), m = Math.round((a - h) * 60); return 'UTC' + s + h + (m ? ':' + pad(m) : ''); }
function fmtNum(n) { return Math.round(n).toLocaleString('fr-FR'); }
function fmtShortDate(ms) { const d = new Date(ms); return pad(d.getUTCDate()) + '/' + pad(d.getUTCMonth() + 1) + '/' + d.getUTCFullYear(); }

// ---- Géographie : la carte suit une projection de type Mercator (recalée sur la carte fournie) ----
const MAP_K = WORLD_W / 2576;
const PROJ = {
  eur: { a: 7.254964187143514, b: 1277.9938418877011, c: 840.7172395425698, d: 9.443193011653566, t: 1.034173680659101 },
  am: { a: 8.532187239257816, b: 1377.6840224959133, c: 674.4904455694815, d: 8.314601242460155, t: 1.0 },
  splitX: 1150 * WORLD_W / 2576
};
function _proj(x) { return x < PROJ.splitX ? PROJ.am : PROJ.eur; }
function _invY(Y, t) { const r = Y * Math.PI / 180; return (2 / t) * (Math.atan(Math.exp(t * r)) - Math.PI / 4) * 180 / Math.PI; }
function lonOfX(x) { const p = _proj(x); return Math.max(-180, Math.min(180, (x / MAP_K - p.b) / p.a)); }
function latOfY(y, x = WORLD_W / 2) { const p = _proj(x); return Math.max(-89, Math.min(89, _invY((p.c - y / MAP_K) / p.d, p.t))); }
function xOfLon(lon, side) { const p = side === 'am' ? PROJ.am : PROJ.eur; return (p.a * lon + p.b) * MAP_K; }
function _fY(lat, t) { const r = Math.max(-89.5, Math.min(89.5, lat)) * Math.PI / 180; return Math.log(Math.tan(Math.PI / 4 + t * r / 2)) / t * 180 / Math.PI; }
function yOfLat(lat, side) { const p = side === 'am' ? PROJ.am : PROJ.eur; return (p.c - p.d * _fY(lat, p.t)) * MAP_K; }
function tzOfX(x) { return Math.max(-12, Math.min(12, Math.round(lonOfX(x) / 15))); }
// bornes en x d'un fuseau, découpées entre la zone Amériques et le reste
function tzSpans(o) {
  const out = [];
  for (const side of ['am', 'eur']) {
    let a = xOfLon(o * 15 - 7.5, side), b = xOfLon(o * 15 + 7.5, side);
    const lo = side === 'am' ? 0 : PROJ.splitX, hi = side === 'am' ? PROJ.splitX : WORLD_W;
    a = Math.max(a, lo); b = Math.min(b, hi);
    if (b > a) out.push([a, b]);
  }
  return out;
}
const SPEED_NORMAL = 1, SPEED_RP = 5;
