/**
 * People known to have sailed on two early Plymouth Colony ships.
 *
 * Mayflower (1620): everyone Wikidata records as taking part in the voyage
 * whose name and dates are known. Fortune (1621): only the passengers named in
 * Wikipedia's article on the ship; no open source lists all 35.
 * Dates are approximate for most of them.
 *
 * Columns: Wikidata item | given names | surnames, with married names and spellings | birth | death
 */
const MAYFLOWER = `
Q1186537|John|Carver||1621
Q1210370|William|Bradford|1590|1657
Q13423148|Henry|Samson/Sampson|1603|1685
Q13512281|Thomas|Tinker||1621
Q1370149|Isaac|Allerton|1586|1659
Q14969232|Wrestling|Brewster|1614|1644
Q16863806|Elizabeth|Tilley/Howland|1607|1687
Q2459817|Francis|Cooke/Cook|1583|1663
Q25184150|Susanna/Susannah|White/Winslow|1590|1675
Q28972094|John|Goodman|1590|1627
Q3375282|Peregrine|White|1620|1704
Q42814660|Dorothy|May/Bradford|1597|1620
Q47087776|Francis|Billington|1606|1684
Q47092966|John|Cooke/Cook|1606|1695
Q501660|Christopher|Jones|1570|1622
Q5112823|Christopher|Martin|1582|1621
Q5163542|Constance/Constanta|Hopkins/Snow|1606|1677
Q5251803|Degory|Priest|1579|1621
Q5342627|Edward|Doty/Doten|1590|1655
Q5343022|Edward|Fuller|1575|1621
Q5345627|Edward|Tilley|1588|1621
Q5480820|Francis|Eaton|1596|1633
Q5544702|George|Soule|1590|1679
Q5940839|Humility|Cooper|1619|
Q6131303|James|Chilton|1556|1620
Q6218491|John|Alden|1599|1687
Q6221890|John|Billington|1580|1630
Q6227444|John|Crackstone/Crackston|1575|1620
Q6240151|John|Howland|1591|1673
Q6260854|John|Tilley|1571|1620
Q6690404|Love|Brewster|1611|1650
Q6778824|Mary|Allerton/Cushman|1616|1699
Q6779116|Mary|Brewster|1560|1627
Q6779213|Mary|Chilton/Winslow|1607|1679
Q6915770|Moses|Fletcher|1564|1621
Q7076252|Oceanus|Hopkins|1620|1626
Q7173006|Peter|Browne/Brown|1594|1633
Q7245574|Priscilla|Mullins/Alden|1602|1685
Q7315713|Resolved|White|1615|1690
Q7327885|Richard|More|1614|1694
Q7329818|Richard|Warren|1578|1628
Q7411436|Samuel|Fuller|1580|1633
Q7609519|Stephen|Hopkins|1581|1644
Q7793619|Thomas|Rogers|1572|1621
Q8015911|William|Mullins|1572|1621
Q8020275|William|White|1587|1621
Q84285434|Joan|Hurst/Tilley||1620
Q864709|William|Brewster|1566|1644
Q864808|Edward|Winslow|1595|1655
Q865313|Myles/Miles|Standish|1584|1656
Q93422918|Giles|Hopkins|1607|1690
Q93424175|Joseph|Rogers|1612|1678
Q96076564|Elizabeth|Barker/Winslow|1595|1621
Q96083108|Mary|Norris/Allerton|1592|1621
Q96197567|Alice|Mullins|1575|1621
Q96206170|Remember|Allerton/Maverick|1614|
Q96208775|Samuel|Eaton|1619|1684
Q96382274|Samuel|Fuller|1608|1683
Q96689367|Bartholomew|Allerton|1612|1658
Q96692123|Eleanor/Elinor|Billington|1582|
Q96693180|Edmund|Margesson|1600|1621
Q96693833|Rose|Standish|1585|1621
Q96693961|William|Latham|1608|1647
Q96693968|Edward|Leister|1590|`;

const FORTUNE = `
Q8005174|William|Bassett|1590|1667
Q7343266|Robert|Cushman|1577|1625
Q7788768|Thomas|Cushman|1607|1691
Q2634629|Philip/Philippe|Delano/de la Noye/Delanoy/De Lannoy|1602|1681
Q7793263|Thomas|Prence|1601|1673
Q63119630|Moses|Simonson/Simmons|1605|1690
|William|Hilton|1585|`;

export type Ship = 'Mayflower' | 'Fortune';
export interface Passenger { ship: Ship; item: string; given: string[]; surnames: string[]; born: number | null; died: number | null }

const parse = (ship: Ship, text: string): Passenger[] =>
  text.trim().split('\n').map((line) => {
    const [item, given, surnames, born, died] = line.split('|');
    return { ship, item, given: given.split('/'), surnames: surnames.split('/'), born: Number(born) || null, died: Number(died) || null };
  });

export const PASSENGERS: Passenger[] = [...parse('Mayflower', MAYFLOWER), ...parse('Fortune', FORTUNE)];
