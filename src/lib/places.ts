/**
 * places.ts — what the Address box offers while it is being typed.
 *
 * Two lists in one: the main places of Sunsari (Itahari, Dharan, Inaruwa) and
 * Morang (Biratnagar) below, and every address already saved on a patient. An
 * address typed once is therefore offered the next time with nothing to set
 * up, and one corrected on the patient stops being offered.
 */

// prettier-ignore
export const PLACES: readonly string[] = [
  // Sunsari: Itahari and around it
  "Itahari", "Itahari Chowk", "Milan Chowk", "Halgada", "Sangit Chowk", "Taltalaiya", "Balgram", "Tarahara", "Khanar", "Pakali",
  "Ekamba", "Hansposa",
  // Sunsari: Dharan
  "Dharan", "Bhanu Chowk", "Chhata Chowk", "Putali Line", "Deshi Line", "Vijayapur", "Ghopa", "Phusre", "Bagarkot", "Pindeshwor",
  "Panchakanya", "Bishnupaduka",
  // Sunsari: Inaruwa and the rest
  "Sunsari", "Inaruwa", "Duhabi", "Ramdhuni", "Jhumka", "Singhiya", "Baklauri", "Dumraha", "Barahakshetra", "Chatara",
  "Chakraghatti", "Prakashpur", "Mahendranagar", "Madhuwan", "Bharaul", "Sonapur", "Simariya", "Bhokraha", "Bhokraha Narsingh",
  "Narsingh Tappu", "Koshi", "Koshi Tappu", "Laukahi", "Haripur", "Sripur", "Paschim Kushaha", "Purba Kushaha", "Harinagar",
  "Bhutaha", "Basantapur", "Babiya", "Dewanganj", "Kaptanganj", "Sahebganj", "Ghuski", "Madhyaharsahi", "Ramganj Belgachhi",
  "Ramganj Senuwari", "Gadhi", "Aurabani", "Madheli", "Madhesa", "Barju", "Chimdi", "Amaduwa", "Amahibelha", "Bhadgaun Sinuwari",
  "Chandbela", "Chhitaha", "Gautampur", "Jalpapur", "Satterjhora", "Tanmuna",
  // Morang: Biratnagar
  "Biratnagar", "Bargachhi", "Bhrikuti Chowk", "Devkota Chowk", "Hatkhola", "Himalaya Road", "Janapath", "Jatuwa", "Kanchanbari",
  "Keshaliya", "Mahendra Chowk", "Main Road", "Munal Path", "Pichhara", "Pokhariya", "Pushpalal Chowk", "Rani", "Roadcess Chowk",
  "Tinpaini", "Tintoliya", "Traffic Chowk", "Baijanathpur",
  // Morang: the rest
  "Morang", "Belbari", "Laxmimarga", "Lalbhitti", "Dangihat", "Kaseni", "Betauna", "Kanepokhari", "Hasandaha", "Keroun",
  "Bayarban", "Pathari", "Pathari Shanischare", "Shanischare", "Urlabari", "Mangalbare", "Rajghat", "Madhumalla",
  "Sundar Haraicha", "Biratchowk", "Gothgaun", "Gachhiya", "Salakpur", "Khorsane", "Haraicha", "Indrapur", "Dulari", "Mrigauliya",
  "Letang", "Jante", "Warangi", "Bhogateni", "Kerabari", "Yangshila", "Patigaun", "Singhadevi", "Ramite Khola", "Miklajung",
  "Tandi", "Rangeli", "Amgachhi", "Babiyabirta", "Darbesa", "Ratuwamai", "Itahara", "Jhurkiya", "Sijuwa", "Mahadeva",
  "Govindapur", "Baradanga", "Amardaha", "Sunawarshi", "Dainiya", "Amaibariyati", "Budhiganga", "Tankisinuwari", "Katahari",
  "Thalaha", "Bhaudaha", "Gramthan", "Banigama", "Tetariya", "Jahada", "Budhanagar", "Majhare", "Sisawani Jahada", "Dhanpalthan",
  "Dangraha", "Hathimudha", "Hoklabari", "Jhorahat", "Kadamaha", "Lakhantari", "Matigachha", "Motipur", "Nocha", "Sidharaha",
  "Sorabhag", "Bahuni", "Sisabani Badahara",
];

const low = (s: string) => s.trim().toLowerCase();

/**
 * The addresses that begin with what was typed, or have a word that does.
 * `saved` is the clinic's own, most used first: those lead. After a comma only
 * the last part is matched ("Ward 4, Bel"). An address typed in full comes
 * first, so choosing the first row never turns it into a longer one. Somebody
 * typing in capitals is offered capitals.
 */
export function matchAddresses(typed: string, saved: readonly string[], limit = 8): string[] {
  const text = low(typed);
  if (!text) return [];

  const spelled = new Map(PLACES.map((p) => [low(p), p]));
  const all = new Map<string, string>();
  for (const s of saved) if (low(s) && !all.has(low(s))) all.set(low(s), spelled.get(low(s)) ?? s.trim());
  for (const p of [...PLACES].sort((a, b) => a.localeCompare(b))) if (!all.has(low(p))) all.set(low(p), p);

  const find = (q: string) => {
    const begins: string[] = [];
    const inside: string[] = [];
    for (const [key, shown] of all) {
      if (key === q) begins.unshift(shown);
      else if (key.startsWith(q)) begins.push(shown);
      else if (key.split(/[\s,/-]+/).some((_, i, words) => words.slice(i).join(" ").startsWith(q))) inside.push(shown);
    }
    return [...begins, ...inside];
  };

  let found = find(text);
  const comma = typed.lastIndexOf(",");
  const last = comma < 0 ? "" : low(typed.slice(comma + 1));
  if (last) found = [...found, ...find(last).filter((f) => !f.includes(",")).map((f) => `${typed.slice(0, comma).trim()}, ${f}`)];

  if (found.length === 1 && low(found[0]!) === text) return [];
  const letters = typed.replace(/[^\p{L}]/gu, "");
  const capitals = letters.length > 1 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
  return [...new Set(found.map((f) => (capitals ? f.toUpperCase() : f)))].slice(0, limit);
}
