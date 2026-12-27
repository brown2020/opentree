import { fold } from '@/lib/research/names';

/**
 * Forms the same given name took in other languages and in parish Latin.
 * Emigrants' names were translated as often as misspelled, so a search for
 * "John Miller" in Germany has to look for "Johann Müller".
 */
const GIVEN: string[][] = [
  ['John', 'Johann', 'Johannes', 'Hans', 'Jan', 'Jean', 'Giovanni', 'Juan', 'João', 'Johan', 'Jens', 'Jón', 'Ivan', 'Seán', 'Ian', 'Evan', 'Joannes', 'Jānis', 'Juhani'],
  ['William', 'Wilhelm', 'Willem', 'Guillaume', 'Guglielmo', 'Guillermo', 'Vilhelm', 'Liam', 'Gulielmus', 'Gwilym'],
  ['James', 'Jacob', 'Jakob', 'Jacques', 'Giacomo', 'Jaime', 'Santiago', 'Diego', 'Seumas', 'Séamus', 'Jacobus', 'Jakub'],
  ['Joseph', 'Josef', 'Giuseppe', 'José', 'Józef', 'Josephus', 'Joosep', 'Seosamh'],
  ['George', 'Georg', 'Jürgen', 'Jörg', 'Georges', 'Giorgio', 'Jorge', 'Jerzy', 'Jiří', 'Georgius', 'Joris', 'Jørgen', 'Göran'],
  ['Henry', 'Heinrich', 'Henri', 'Enrico', 'Enrique', 'Hendrik', 'Henrik', 'Henricus', 'Henryk', 'Jindřich'],
  ['Charles', 'Karl', 'Carl', 'Carlo', 'Carlos', 'Karel', 'Karol', 'Carolus'],
  ['Peter', 'Pierre', 'Pietro', 'Pedro', 'Pieter', 'Petrus', 'Per', 'Peder', 'Piotr', 'Petr', 'Pyotr', 'Peadar'],
  ['Michael', 'Michel', 'Michele', 'Miguel', 'Mikael', 'Michał', 'Mikhail', 'Mícheál'],
  ['Andrew', 'Andreas', 'Anders', 'André', 'Andrea', 'Andrés', 'Andrzej', 'Ondřej', 'Andries'],
  ['Lawrence', 'Lorenz', 'Laurent', 'Lorenzo', 'Lars', 'Lauritz', 'Laurentius', 'Wawrzyniec'],
  ['Frederick', 'Friedrich', 'Frédéric', 'Federico', 'Frederik', 'Fritz', 'Fredericus', 'Fryderyk'],
  ['Francis', 'Franz', 'François', 'Francesco', 'Francisco', 'Frans', 'Franciszek', 'František', 'Franciscus'],
  ['Louis', 'Ludwig', 'Luigi', 'Luis', 'Lodewijk', 'Ludovicus', 'Lewis', 'Ludvig'],
  ['Matthew', 'Matthias', 'Mathieu', 'Matteo', 'Mateo', 'Mattias', 'Mateusz', 'Matěj', 'Thijs'],
  ['Stephen', 'Stefan', 'Étienne', 'Stefano', 'Esteban', 'Steffen', 'Stephanus', 'Szczepan', 'István'],
  ['Nicholas', 'Nikolaus', 'Klaus', 'Nicolas', 'Nicola', 'Nicolás', 'Niels', 'Nils', 'Mikołaj', 'Nicolaus'],
  ['Christian', 'Christen', 'Kristian', 'Cristiano', 'Karsten', 'Krystian'],
  ['Christopher', 'Christoph', 'Kristoffer', 'Cristoforo', 'Cristóbal', 'Christophe', 'Krzysztof'],
  ['Anthony', 'Anton', 'Antoine', 'Antonio', 'Antonius', 'Antoni', 'Teunis', 'Antonín'],
  ['Mary', 'Maria', 'Marie', 'Mari', 'Marija', 'Máire', 'Mairi', 'Marja'],
  ['Elizabeth', 'Elisabeth', 'Elsbeth', 'Élisabeth', 'Elisabetta', 'Isabel', 'Elżbieta', 'Alžběta', 'Lisbet', 'Elspeth', 'Eilís'],
  ['Catherine', 'Katharina', 'Katarina', 'Caterina', 'Catalina', 'Katarzyna', 'Kateřina', 'Trijntje', 'Karen', 'Kari', 'Caitlín'],
  ['Margaret', 'Margarethe', 'Margaretha', 'Marguerite', 'Margherita', 'Margarita', 'Małgorzata', 'Grietje', 'Marit', 'Gretchen', 'Mairéad'],
  ['Anne', 'Anna', 'Hannah', 'Ana', 'Annetje', 'Áine', 'Ane'],
  ['Barbara', 'Barbe', 'Bárbara', 'Barbro', 'Varvara'],
  ['Dorothy', 'Dorothea', 'Dorthe', 'Dorothée', 'Dorota'],
  ['Helen', 'Helena', 'Elena', 'Hélène', 'Ellen', 'Helene', 'Eleni'],
  ['Eva', 'Eve', 'Ewa', 'Ève'],
  ['Bridget', 'Brigitte', 'Birgitta', 'Brigida', 'Brighid', 'Brita', 'Berit'],
];

/** Surnames immigrants commonly translated or respelled, both ways. */
const SURNAME: string[][] = [
  ['Smith', 'Schmidt', 'Schmitt', 'Schmid', 'Smit', 'Smid', 'Kovács', 'Kowalski', 'Lefebvre', 'Ferrari'],
  ['Miller', 'Müller', 'Mueller', 'Muller', 'Möller', 'Molnár', 'Mulder', 'Meunier', 'Mlynář'],
  ['Taylor', 'Schneider', 'Snyder', 'Snider', 'Kleermaker', 'Krawczyk', 'Sartori', 'Skrædder'],
  ['Shoemaker', 'Schumacher', 'Schuhmacher', 'Schoenmaker', 'Shoemake'],
  ['Carpenter', 'Zimmermann', 'Zimmerman', 'Timmerman', 'Charpentier', 'Snekker'],
  ['Baker', 'Becker', 'Bakker', 'Beck', 'Boulanger', 'Fornari', 'Piekarz'],
  ['Fisher', 'Fischer', 'Visser', 'Fisker', 'Pescatore', 'Rybak'],
  ['Weaver', 'Weber', 'Webber', 'Wever', 'Tkacz', 'Tisserand'],
  ['King', 'König', 'Koenig', 'Koning', 'Leroy', 'Roy', 'Król'],
  ['Young', 'Jung', 'Junge', 'De Jong', 'Lejeune', 'Yung'],
  ['Black', 'Schwarz', 'Schwartz', 'Swart', 'Lenoir', 'Czarny', 'Černý'],
  ['White', 'Weiss', 'Weiß', 'Wise', 'De Witt', 'Leblanc', 'Bianchi', 'Biały'],
  ['Brown', 'Braun', 'Bruun', 'Bruin', 'Lebrun', 'Bruno'],
  ['Newman', 'Neumann', 'Nieman', 'Nyman', 'Nowak', 'Novák'],
  ['Wood', 'Wald', 'Walt', 'Dubois', 'Bos', 'Skov'],
  ['Stone', 'Stein', 'Steen', 'Lapierre', 'Pietra'],
  ['Church', 'Kirch', 'Kirk', 'Kerk', 'Leglise'],
  ['Carter', 'Wagner', 'Waggoner', 'Wagoner', 'Wagenaar', 'Charron'],
  ['Cook', 'Koch', 'Kok', 'Kuchar', 'Cuoco'],
  ['Hunter', 'Jäger', 'Jaeger', 'Yeager', 'Jager', 'Chasseur'],
  ['Little', 'Klein', 'Kline', 'Cline', 'Petit', 'Lepetit', 'Piccolo', 'Malý'],
  ['Good', 'Guth', 'Gut', 'Goede', 'Lebon'],
  ['Berg', 'Hill', 'Bergh', 'Dumont', 'Monti'],
];

const without = (list: string[], name: string) => list.filter((n) => fold(n) !== fold(name));
const group = (table: string[][], name: string) => table.find((row) => row.some((n) => fold(n) === fold(name)));

/** Spelling changes clerks made by ear: Meyer/Maier, Kohl/Cole, Thompson/Tomson. */
function respell(surname: string): string[] {
  const out = new Set<string>();
  const swap = (from: RegExp, to: string) => {
    if (from.test(surname)) out.add(surname.replace(from, to));
  };
  swap(/ü/gi, 'ue'); swap(/ö/gi, 'oe'); swap(/ä/gi, 'ae'); swap(/ß/g, 'ss'); swap(/ø/gi, 'o'); swap(/å/gi, 'aa');
  swap(/ue(?=[a-z])/i, 'ü'); swap(/oe(?=[a-z])/i, 'ö');
  swap(/^K/, 'C'); swap(/^C(?=[aourl])/, 'K'); swap(/^J/, 'Y'); swap(/^Sch(?=[lmnw])/, 'S'); swap(/^V/, 'W'); swap(/^W/, 'V'); swap(/^Mac(?=[A-Z])/, 'Mc'); swap(/^Mc/, 'Mac'); swap(/^O'/, '');
  swap(/ey(?=er?s?$|$)/, 'y'); swap(/ei/, 'ie'); swap(/ie(?=[a-z])/, 'ei'); swap(/ph/, 'f'); swap(/th/, 't'); swap(/tz$/, 'ts'); swap(/mann$/, 'man'); swap(/man$/, 'mann');
  swap(/sen$/, 'son'); swap(/son$/, 'sen'); swap(/sson$/, 'son'); swap(/(.)\1/, '$1'); swap(/e$/, ''); swap(/ck$/, 'k');
  return [...out].filter((v) => v.length > 1 && fold(v) !== fold(surname));
}

export interface NameForms { given: string[]; surname: string[] }

/** Other forms a name may appear under, most useful first. */
export function nameForms(given: string, surname: string): NameForms {
  const first = given.trim().split(/\s+/)[0] ?? '';
  return {
    given: without(group(GIVEN, first) ?? [], first).slice(0, 12),
    surname: [...new Set([...without(group(SURNAME, surname) ?? [], surname), ...respell(surname)])].slice(0, 12),
  };
}
