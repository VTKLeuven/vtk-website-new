import type { SpelTopic } from "./topics";
import type { Vraag } from "./vragen/types";

/**
 * De handgeschreven vragen van de dagelijkse quiz (Spelen in de app). De rest van
 * de vragen komt uit de generatoren in `vragen/`.
 *
 * Een rij: onderwerp, de vraag in het Nederlands en in het Engels, de vier
 * mogelijkheden (de **eerste is juist**), de vier in het Engels als die anders
 * zijn (anders `null`), en eventueel een korte uitleg. De server schudt de
 * mogelijkheden per dag (`daily.ts`), dus de volgorde hier verraadt niets.
 *
 * **De toon**: zoals een student een vraag stelt op de quiz van de kring, niet
 * zoals een handboek. **De regels**: één antwoord dat onbetwistbaar juist is,
 * drie foute die geloofwaardig zijn maar niet half juist, en geen vraag over iets
 * dat verandert (wie praeses is, hoeveel studenten er zijn).
 *
 * De id volgt uit de plaats (`q001`). **Enkel achteraan toevoegen**, en nooit een
 * rij schrappen: een quiz die loopt, bewaart de id's van zijn vragen. Moet een
 * vraag weg, vervang ze dan op dezelfde plek door een andere.
 */
type Vier = [string, string, string, string];
type Rij = [SpelTopic, string, string, Vier, (Vier | null)?, [string, string]?];

const RIJEN: Rij[] = [
  // ── Wiskunde ──────────────────────────────────────────────────────────────
  ["wiskunde", "Je prof noemt het 'triviaal'. Wat is de afgeleide van sin(x)?", "Your prof calls it 'trivial'. What's the derivative of sin(x)?", ["cos(x)", "−cos(x)", "−sin(x)", "tan(x)"]],
  ["wiskunde", "∫ 1/x dx, zonder spieken:", "∫ 1/x dx, no peeking:", ["ln|x| + C", "−1/x² + C", "x⁰ + C", "eˣ + C"]],
  ["wiskunde", "Hoeveel is e^(iπ)?", "What's e^(iπ)?", ["−1", "1", "i", "0"], null, ["Euler: e^(iπ) = cos π + i·sin π = −1.", "Euler: e^(iπ) = cos π + i·sin π = −1."]],
  ["wiskunde", "Hoeveel is 0! (nul faculteit)?", "What's 0! (zero factorial)?", ["1", "0", "onbepaald", "∞"], ["1", "0", "not defined", "∞"], ["Er is precies één manier om niks te ordenen.", "There's exactly one way to arrange nothing."]],
  ["wiskunde", "Hoeveel priemgetallen liggen er tussen 1 en 20?", "How many primes are there between 1 and 20?", ["8", "7", "9", "10"], null, ["2, 3, 5, 7, 11, 13, 17 en 19.", "2, 3, 5, 7, 11, 13, 17 and 19."]],
  ["wiskunde", "Wat is de determinant van de 3×3-eenheidsmatrix?", "What's the determinant of the 3×3 identity matrix?", ["1", "0", "3", "9"]],
  ["wiskunde", "Hoeveel ribben heeft een kubus?", "How many edges does a cube have?", ["12", "8", "6", "24"]],
  ["wiskunde", "lim x→0 van sin(x)/x?", "lim x→0 of sin(x)/x?", ["1", "0", "∞", "bestaat niet"], ["1", "0", "∞", "doesn't exist"]],
  ["wiskunde", "log₂(1024) is...", "log₂(1024) is...", ["10", "9", "12", "512"]],
  ["wiskunde", "Hoeveel is i⁴?", "What's i⁴?", ["1", "−1", "i", "−i"]],
  ["wiskunde", "Wat is de som van de hoeken in een vijfhoek?", "What do the angles of a pentagon add up to?", ["540°", "360°", "720°", "480°"]],
  ["wiskunde", "De gulden snede is ongeveer...", "The golden ratio is about...", ["1,618", "1,414", "2,718", "3,142"], ["1.618", "1.414", "2.718", "3.142"]],
  ["wiskunde", "Op hoeveel manieren zet je 4 vrienden op een rij voor een foto?", "In how many ways can you line up 4 friends for a photo?", ["24", "16", "12", "256"], null, ["4! = 4·3·2·1.", "4! = 4·3·2·1."]],
  ["wiskunde", "Wat is de kans op dubbel zes met twee dobbelstenen?", "What are the odds of double six with two dice?", ["1/36", "1/12", "1/6", "2/36"]],
  ["wiskunde", "Welk getal is géén priemgetal? Klassieke valstrik.", "Which number is not prime? Classic trap.", ["91", "89", "97", "83"], null, ["91 = 7 · 13. Hij ziet er priem uit, maar nee.", "91 = 7 · 13. Looks prime, isn't."]],
  ["wiskunde", "De afgeleide van eˣ is...", "The derivative of eˣ is...", ["eˣ", "x·eˣ⁻¹", "ln(x)", "eˣ⁻¹"]],
  ["wiskunde", "Een vierkante matrix is inverteerbaar als zijn determinant...", "A square matrix is invertible if its determinant...", ["niet 0 is", "0 is", "positief is", "1 is"], ["isn't 0", "is 0", "is positive", "is 1"]],
  ["wiskunde", "Hoeveel is 1/2 + 1/4 + 1/8 + ... tot in het oneindige?", "What's 1/2 + 1/4 + 1/8 + ... forever?", ["1", "2", "∞", "1/2"]],
  ["wiskunde", "Elektrotechnici schrijven de imaginaire eenheid als j. Waarom?", "Electrical engineers write the imaginary unit as j. Why?", ["i is al de stroom", "j is korter om te schrijven", "Een typfout die bleef", "i is gereserveerd voor wiskundigen"], ["i is already current", "j is quicker to write", "A typo that stuck", "i is reserved for mathematicians"]],
  ["wiskunde", "Welke is irrationeel?", "Which one is irrational?", ["√2", "0,333...", "22/7", "√16"], ["√2", "0.333...", "22/7", "√16"]],
  ["wiskunde", "Wat is het kleinste perfecte getal (de som van zijn delers)?", "What's the smallest perfect number (the sum of its divisors)?", ["6", "28", "1", "12"]],
  ["wiskunde", "Hoeveel diagonalen heeft een zeshoek?", "How many diagonals does a hexagon have?", ["9", "6", "12", "15"], null, ["n(n − 3)/2 = 6·3/2.", "n(n − 3)/2 = 6·3/2."]],

  // ── Fysica ────────────────────────────────────────────────────────────────
  ["fysica", "Hoe snel gaat licht ongeveer in vacuüm?", "Roughly how fast does light travel in vacuum?", ["300 000 km/s", "300 000 km/h", "30 000 km/s", "3 000 000 km/s"], ["300,000 km/s", "300,000 km/h", "30,000 km/s", "3,000,000 km/s"]],
  ["fysica", "In welke eenheid druk je een kracht uit?", "What's the unit of force?", ["newton", "joule", "watt", "pascal"]],
  ["fysica", "Je gaat naar de maan. Wat blijft er hetzelfde?", "You go to the moon. What stays the same?", ["Je massa", "Je gewicht", "Je valversnelling", "De zwaartekracht op jou"], ["Your mass", "Your weight", "Your fall acceleration", "The gravity on you"]],
  ["fysica", "g op aarde is ongeveer...", "g on Earth is about...", ["9,81 m/s²", "9,81 m/s", "1,62 m/s²", "98,1 m/s²"], ["9.81 m/s²", "9.81 m/s", "1.62 m/s²", "98.1 m/s²"]],
  ["fysica", "Bij welke temperatuur zijn °C en °F gelijk?", "At what temperature are °C and °F equal?", ["−40", "0", "−32", "100"]],
  ["fysica", "Eén joule is...", "One joule is...", ["1 N·m", "1 W/s", "1 kg·m/s", "1 N/m"]],
  ["fysica", "Een ijsblok drijft in een glas dat tot de rand vol water staat. Het smelt. Wat gebeurt er?", "An ice cube floats in a glass filled to the brim. It melts. What happens?", ["Het glas loopt niet over", "Het glas loopt over", "Het waterpeil zakt flink", "Hangt af van de temperatuur van de kamer"], ["The glass doesn't overflow", "The glass overflows", "The water level drops a lot", "Depends on the room temperature"], ["Drijvend ijs verplaatst exact zijn eigen gewicht aan water.", "Floating ice displaces exactly its own weight in water."]],
  ["fysica", "Welke kleur licht heeft de kortste golflengte?", "Which colour of light has the shortest wavelength?", ["violet", "rood", "groen", "geel"], ["violet", "red", "green", "yellow"]],
  ["fysica", "Wat meet je in hertz?", "What do you measure in hertz?", ["frequentie", "golflengte", "amplitude", "energie"], ["frequency", "wavelength", "amplitude", "energy"]],
  ["fysica", "Op de maan laat je een hamer en een veer vallen. Wat landt eerst?", "On the moon you drop a hammer and a feather. Which lands first?", ["Tegelijk", "De hamer", "De veer", "Ze blijven zweven"], ["Same time", "The hammer", "The feather", "They float"]],
  ["fysica", "Waarom is de lucht blauw?", "Why is the sky blue?", ["Rayleigh-verstrooiing", "De oceaan weerspiegelt erin", "Ozon kleurt het licht", "Het Dopplereffect"], ["Rayleigh scattering", "It reflects the ocean", "Ozone colours the light", "The Doppler effect"]],
  ["fysica", "In welke eenheid meet je druk?", "What's the unit of pressure?", ["pascal", "newton", "joule", "tesla"]],
  ["fysica", "1 bar is ongeveer...", "1 bar is roughly...", ["100 kPa", "1 kPa", "10 kPa", "1000 kPa"]],
  ["fysica", "Wat zegt E = mc² eigenlijk?", "What does E = mc² actually say?", ["Massa en energie zijn equivalent", "Energie is massa maal snelheid", "Licht heeft massa", "Massa neemt toe met de tijd"], ["Mass and energy are equivalent", "Energy is mass times speed", "Light has mass", "Mass grows over time"]],
  ["fysica", "Welk deeltje heeft geen lading?", "Which particle has no charge?", ["neutron", "proton", "elektron", "positron"], ["neutron", "proton", "electron", "positron"]],
  ["fysica", "Welke Belg kreeg in 2013 samen met Peter Higgs de Nobelprijs fysica?", "Which Belgian shared the 2013 Nobel Prize in Physics with Peter Higgs?", ["François Englert", "Robert Brout", "Georges Lemaître", "Christian de Duve"], null, ["Brout werkte mee, maar was in 2011 overleden.", "Brout co-developed it, but died in 2011."]],
  ["fysica", "Hoe lang doet zonlicht erover om bij ons te geraken?", "How long does sunlight take to reach us?", ["Ongeveer 8 minuten", "Ongeveer 8 seconden", "Ongeveer 8 uur", "Meteen"], ["About 8 minutes", "About 8 seconds", "About 8 hours", "Instantly"]],
  ["fysica", "Wat gebeurt er met het kookpunt van water hoog in de bergen?", "What happens to water's boiling point high in the mountains?", ["Het daalt", "Het stijgt", "Het blijft gelijk", "Water kookt daar niet"], ["It drops", "It rises", "It stays the same", "Water doesn't boil there"]],
  ["fysica", "Eén kWh is in joule...", "One kWh in joules is...", ["3,6 MJ", "1 kJ", "3600 J", "1 MJ"], ["3.6 MJ", "1 kJ", "3600 J", "1 MJ"]],
  ["fysica", "Welke kracht houdt de maan in haar baan?", "Which force keeps the moon in orbit?", ["Zwaartekracht", "Magnetisme", "De centrifugale kracht", "De zonnewind"], ["Gravity", "Magnetism", "Centrifugal force", "The solar wind"]],
  ["fysica", "Hoe snel gaat geluid ongeveer in lucht?", "Roughly how fast is sound in air?", ["343 m/s", "34 m/s", "3430 m/s", "1235 m/s"]],
  ["fysica", "Waarom drijft ijs op water?", "Why does ice float on water?", ["IJs is minder dicht dan water", "In elk ijsblokje zit lucht", "Door de oppervlaktespanning", "IJs is lichter van kleur"], ["Ice is less dense than water", "Every ice cube contains air", "Because of surface tension", "Ice is lighter in colour"]],

  // ── Chemie ────────────────────────────────────────────────────────────────
  ["chemie", "Wat strooi je eigenlijk op je frietjes?", "What are you actually sprinkling on your fries?", ["NaCl", "KCl", "NaOH", "Na₂CO₃"]],
  ["chemie", "Welk symbool heeft goud?", "What's the symbol for gold?", ["Au", "Ag", "Go", "Gd"]],
  ["chemie", "Welk symbool heeft ijzer?", "What's the symbol for iron?", ["Fe", "Ir", "I", "Fr"]],
  ["chemie", "Welke pH heeft zuiver water bij 25 °C?", "What's the pH of pure water at 25 °C?", ["7", "0", "14", "1"]],
  ["chemie", "Welk gas zorgt voor de bubbels in je pintje?", "Which gas makes the bubbles in your beer?", ["CO₂", "O₂", "N₂", "H₂"]],
  ["chemie", "Welk element heeft atoomnummer 1?", "Which element has atomic number 1?", ["waterstof", "helium", "lithium", "zuurstof"], ["hydrogen", "helium", "lithium", "oxygen"]],
  ["chemie", "Welk metaal is vloeibaar bij kamertemperatuur?", "Which metal is liquid at room temperature?", ["kwik", "gallium", "lood", "natrium"], ["mercury", "gallium", "lead", "sodium"], ["Gallium smelt pas bij 29,8 °C, dus net niet.", "Gallium only melts at 29.8 °C, so not quite."]],
  ["chemie", "Hoeveel deeltjes zitten er in een mol?", "How many particles are in a mole?", ["6,022·10²³", "6,022·10²²", "3,14·10²³", "1,602·10⁻¹⁹"], ["6.022·10²³", "6.022·10²²", "3.14·10²³", "1.602·10⁻¹⁹"]],
  ["chemie", "Welk gas zit het meest in de lucht?", "Which gas makes up most of the air?", ["stikstof", "zuurstof", "CO₂", "argon"], ["nitrogen", "oxygen", "CO₂", "argon"]],
  ["chemie", "Welk zuur zit er in je maag?", "Which acid is in your stomach?", ["zoutzuur", "zwavelzuur", "azijnzuur", "citroenzuur"], ["hydrochloric acid", "sulfuric acid", "acetic acid", "citric acid"]],
  ["chemie", "Wat is de formule van ozon?", "What's the formula of ozone?", ["O₃", "O₂", "CO", "H₂O₂"]],
  ["chemie", "Wie liet in zijn periodiek systeem gaten voor elementen die nog niemand gevonden had?", "Who left gaps in his periodic table for elements nobody had found yet?", ["Mendelejev", "Lavoisier", "Marie Curie", "Niels Bohr"], ["Mendeleev", "Lavoisier", "Marie Curie", "Niels Bohr"]],
  ["chemie", "Wat is een isotoop?", "What's an isotope?", ["Hetzelfde element met een ander aantal neutronen", "Een positief geladen ion", "Een molecule met twee atomen", "Een element met evenveel protonen als neutronen"], ["The same element with a different number of neutrons", "A positively charged ion", "A molecule with two atoms", "An element with equal protons and neutrons"]],
  ["chemie", "Welke alcohol zit er in je pintje?", "Which alcohol is in your beer?", ["ethanol", "methanol", "propanol", "glycerol"]],
  ["chemie", "Wat krijg je als waterstof verbrandt?", "What do you get when hydrogen burns?", ["water", "CO₂", "methaan", "ozon"], ["water", "CO₂", "methane", "ozone"]],
  ["chemie", "Welke Gentenaar vond bakeliet uit, de eerste echte kunststof?", "Which Ghent-born chemist invented Bakelite, the first real plastic?", ["Leo Baekeland", "Ernest Solvay", "Lieven Gevaert", "Zénobe Gramme"]],
  ["chemie", "Van vast meteen naar gas, zonder vloeibaar te worden. Hoe heet dat?", "Solid straight to gas, skipping liquid. What's that called?", ["sublimatie", "condensatie", "verdamping", "depositie"], ["sublimation", "condensation", "evaporation", "deposition"]],
  ["chemie", "Wat doet een katalysator?", "What does a catalyst do?", ["Een reactie versnellen zonder zelf op te raken", "Een reactie stoppen", "De opbrengst verdubbelen", "De temperatuur verhogen"], ["Speed up a reaction without being used up", "Stop a reaction", "Double the yield", "Raise the temperature"]],
  ["chemie", "Wat zit er in zo'n lachgaspatroon?", "What's in a laughing gas canister?", ["N₂O", "NO₂", "CO₂", "NH₃"]],
  ["chemie", "Welk element zit in alle organische stoffen?", "Which element is in every organic compound?", ["koolstof", "stikstof", "zuurstof", "zwavel"], ["carbon", "nitrogen", "oxygen", "sulfur"]],
  ["chemie", "Bij welke temperatuur kookt ethanol ongeveer?", "Roughly at what temperature does ethanol boil?", ["78 °C", "100 °C", "64 °C", "56 °C"]],

  // ── Informatica ───────────────────────────────────────────────────────────
  ["informatica", "Hoeveel bits zitten er in een byte?", "How many bits in a byte?", ["8", "4", "16", "10"]],
  ["informatica", "Waar staat HTML voor?", "What does HTML stand for?", ["HyperText Markup Language", "HighText Machine Language", "HyperTool Multi Language", "Home Tool Markup Language"]],
  ["informatica", "Waar is Python naar genoemd?", "What is Python named after?", ["Monty Python", "De slang", "De kat van de maker", "Een Griekse god"], ["Monty Python", "The snake", "The creator's cat", "A Greek god"]],
  ["informatica", "Wie wordt gezien als de eerste programmeur ooit?", "Who's considered the very first programmer?", ["Ada Lovelace", "Alan Turing", "Grace Hopper", "Charles Babbage"]],
  ["informatica", "Iemand doet 'git push --force' op main, zonder iets te zeggen. Wat is dat?", "Someone runs 'git push --force' on main without telling anyone. What is that?", ["Een slechte dag voor het hele team", "Een backup", "Een nieuwe branch", "Een code review"], ["A bad day for the whole team", "A backup", "A new branch", "A code review"]],
  ["informatica", "Wat is de tijdcomplexiteit van binair zoeken?", "What's the time complexity of binary search?", ["O(log n)", "O(n)", "O(n log n)", "O(1)"]],
  ["informatica", "Welke datastructuur is 'last in, first out'?", "Which data structure is 'last in, first out'?", ["stack", "queue", "heap", "hashtabel"], ["stack", "queue", "heap", "hash table"]],
  ["informatica", "Wat geeft 0.1 + 0.2 == 0.3 in de meeste programmeertalen?", "What does 0.1 + 0.2 == 0.3 give in most languages?", ["false", "true", "een fout", "0.3"], ["false", "true", "an error", "0.3"], ["Het is 0.30000000000000004. Floats, eh.", "It's 0.30000000000000004. Floats, man."]],
  ["informatica", "Welke HTTP-code betekent 'niet gevonden'?", "Which HTTP code means 'not found'?", ["404", "500", "200", "403"]],
  ["informatica", "Wat is een race condition?", "What's a race condition?", ["Een fout die afhangt van welke thread eerst is", "Een wedstrijd tussen processoren", "Een te trage lus", "Een fout in de compiler"], ["A bug that depends on which thread goes first", "A contest between processors", "A loop that's too slow", "A compiler bug"]],
  ["informatica", "Hoeveel verschillende waarden past er in een 8-bit unsigned integer?", "How many different values fit in an 8-bit unsigned integer?", ["256", "255", "128", "512"]],
  ["informatica", "Welke taal draait er in je browser?", "Which language runs in your browser?", ["JavaScript", "Java", "C#", "Python"]],
  ["informatica", "Wie begon Linux?", "Who started Linux?", ["Linus Torvalds", "Bill Gates", "Steve Jobs", "Guido van Rossum"]],
  ["informatica", "Waar staat CPU voor?", "What does CPU stand for?", ["Central Processing Unit", "Computer Power Unit", "Central Program Utility", "Core Processing Unit"]],
  ["informatica", "Welk algoritme zoekt het kortste pad in een graaf met positieve gewichten?", "Which algorithm finds the shortest path in a graph with positive weights?", ["Dijkstra", "Kruskal", "Quicksort", "Bubble sort"]],
  ["informatica", "Wat doet een compiler?", "What does a compiler do?", ["Broncode omzetten naar machinecode", "Code regel per regel uitvoeren", "Fouten vanzelf verbeteren", "Je code online zetten"], ["Turn source code into machine code", "Run code line by line", "Fix bugs automatically", "Put your code online"]],
  ["informatica", "Wat is de Unix-tijd van 1 januari 1970 om middernacht UTC?", "What's the Unix time of midnight UTC on 1 January 1970?", ["0", "1", "1970", "−1"]],
  ["informatica", "Welke is géén programmeertaal?", "Which one is not a programming language?", ["HTTP", "Rust", "Go", "Kotlin"]],
  ["informatica", "Hoeveel is 2¹⁰?", "What's 2¹⁰?", ["1024", "1000", "2048", "512"]],
  ["informatica", "Welke Belg schreef mee het voorstel voor het World Wide Web?", "Which Belgian co-wrote the proposal for the World Wide Web?", ["Robert Cailliau", "Paul Otlet", "Frank De Winne", "Pieter Abbeel"]],

  // ── Elektro ───────────────────────────────────────────────────────────────
  ["elektro", "Welke spanning staat er op een stopcontact op kot?", "What voltage is on a Belgian wall socket?", ["230 V", "110 V", "400 V", "12 V"]],
  ["elektro", "Op welke frequentie draait het Europese net?", "What frequency does the European grid run at?", ["50 Hz", "60 Hz", "100 Hz", "25 Hz"]],
  ["elektro", "De wet van Ohm, zonder nadenken:", "Ohm's law, no thinking:", ["U = R·I", "U = R/I", "P = R·I", "I = U·R"]],
  ["elektro", "Wat is de eenheid van capaciteit?", "What's the unit of capacitance?", ["farad", "henry", "siemens", "tesla"]],
  ["elektro", "Wat is de eenheid van inductantie?", "What's the unit of inductance?", ["henry", "farad", "weber", "ohm"]],
  ["elektro", "Twee weerstanden van 10 Ω in parallel geven...", "Two 10 Ω resistors in parallel give...", ["5 Ω", "20 Ω", "10 Ω", "100 Ω"]],
  ["elektro", "Wat doet een diode?", "What does a diode do?", ["Stroom in één richting doorlaten", "De spanning verhogen", "Energie opslaan", "Frequentie meten"], ["Let current through one way only", "Raise the voltage", "Store energy", "Measure frequency"]],
  ["elektro", "Waarom werken hoogspanningslijnen met zo'n hoge spanning?", "Why do power lines use such high voltage?", ["Lagere stroom, dus minder verlies", "Het is goedkoper om te maken", "Zo blijven vogels weg", "De stroom gaat dan sneller"], ["Lower current, so fewer losses", "It's cheaper to make", "It keeps birds away", "The current goes faster"]],
  ["elektro", "Welke kleur heeft de aardingsdraad?", "What colour is the earth wire?", ["geel-groen", "blauw", "bruin", "zwart"], ["green-yellow", "blue", "brown", "black"]],
  ["elektro", "Welke kleur heeft de nulleider bij ons?", "What colour is the neutral wire in Belgium?", ["blauw", "geel-groen", "bruin", "rood"], ["blue", "green-yellow", "brown", "red"]],
  ["elektro", "Een toestel trekt 2 A op 230 V. Hoeveel vermogen is dat?", "A device draws 2 A at 230 V. How much power?", ["460 W", "115 W", "232 W", "4600 W"]],
  ["elektro", "Wat zegt de stroomwet van Kirchhoff?", "What does Kirchhoff's current law say?", ["De som van de stromen in een knoop is nul", "De som van de spanningen in een lus is nul", "Stroom is spanning gedeeld door weerstand", "Vermogen is spanning maal stroom"], ["The currents into a node sum to zero", "The voltages around a loop sum to zero", "Current is voltage over resistance", "Power is voltage times current"]],
  ["elektro", "Welke poort geeft 1 als de twee ingangen verschillen?", "Which gate outputs 1 when the two inputs differ?", ["XOR", "AND", "NOR", "NAND"]],
  ["elektro", "Wat doet een transformator?", "What does a transformer do?", ["Wisselspanning omzetten naar een andere wisselspanning", "Gelijkstroom omzetten naar wisselstroom", "Wisselstroom omzetten naar gelijkstroom", "Spanning omzetten naar frequentie"], ["Turn one AC voltage into another", "Turn DC into AC", "Turn AC into DC", "Turn voltage into frequency"]],
  ["elektro", "Welke Belg bouwde in 1871 de eerste dynamo die de industrie echt kon gebruiken?", "Which Belgian built the first dynamo industry could really use, in 1871?", ["Zénobe Gramme", "Ernest Solvay", "Adolphe Sax", "Etienne Lenoir"]],
  ["elektro", "Wat beschermt jou (niet de draden) tegen een schok?", "What protects you (not the wires) from a shock?", ["De verliesstroomschakelaar", "De zekering", "De stekker", "De meter"], ["The residual current device", "The fuse", "The plug", "The meter"]],
  ["elektro", "Welk materiaal is een halfgeleider?", "Which material is a semiconductor?", ["silicium", "koper", "glas", "rubber"], ["silicon", "copper", "glass", "rubber"]],
  ["elektro", "Je steekt een led er verkeerd in. Wat gebeurt er?", "You put an LED in backwards. What happens?", ["Hij brandt niet", "Hij brandt feller", "Hij krijgt een andere kleur", "Niks, hij werkt gewoon"], ["It doesn't light", "It gets brighter", "It changes colour", "Nothing, it just works"]],
  ["elektro", "Wat is de eenheid van lading?", "What's the unit of electric charge?", ["coulomb", "ampère", "volt", "joule"], ["coulomb", "ampere", "volt", "joule"]],
  ["elektro", "Wat kan een gewone multimeter niet meten?", "What can't a regular multimeter measure?", ["De lichtsnelheid", "Spanning", "Stroom", "Weerstand"], ["The speed of light", "Voltage", "Current", "Resistance"]],

  // ── Bouwkunde ─────────────────────────────────────────────────────────────
  ["bouwkunde", "Waarom steken er stalen staven in beton?", "Why is there steel in concrete?", ["Beton kan slecht tegen trek", "Anders roest het beton", "Staal maakt het lichter", "Voor de kleur"], ["Concrete is bad in tension", "Otherwise the concrete rusts", "Steel makes it lighter", "For the colour"]],
  ["bouwkunde", "Hoe hoog is de Burj Khalifa ongeveer?", "Roughly how tall is the Burj Khalifa?", ["828 m", "541 m", "1 km", "632 m"]],
  ["bouwkunde", "Waarom helt de toren van Pisa?", "Why does the Tower of Pisa lean?", ["De grond is aan één kant te zacht", "Hij werd scheef ontworpen", "Door een aardbeving", "Door de wind"], ["The ground is too soft on one side", "It was designed that way", "An earthquake", "The wind"]],
  ["bouwkunde", "Na hoeveel dagen test men meestal de sterkte van beton?", "After how many days is concrete strength usually tested?", ["28", "7", "100", "365"]],
  ["bouwkunde", "Wat stelt het Atomium voor?", "What does the Atomium represent?", ["Een vergroot ijzerkristal", "Een vergrote watermolecule", "Het zonnestelsel", "Een stuk DNA"], ["A magnified iron crystal", "A magnified water molecule", "The solar system", "A piece of DNA"]],
  ["bouwkunde", "Waarom heeft een brug uitzettingsvoegen?", "Why do bridges have expansion joints?", ["Om het uitzetten door warmte op te vangen", "Om water af te voeren", "Voor de looks", "Om de brug lichter te maken"], ["To absorb expansion from heat", "To drain water", "For the looks", "To make the bridge lighter"]],
  ["bouwkunde", "Welke vorm zie je overal in een vakwerkbrug?", "Which shape is everywhere in a truss bridge?", ["driehoek", "vierkant", "cirkel", "zeshoek"], ["triangle", "square", "circle", "hexagon"]],
  ["bouwkunde", "Waarvan is de koepel van het Pantheon in Rome gemaakt?", "What is the dome of the Pantheon in Rome made of?", ["Ongewapend beton", "Gewapend beton", "Staal", "Puur marmer"], ["Unreinforced concrete", "Reinforced concrete", "Steel", "Solid marble"]],
  ["bouwkunde", "Waarom zakt Venetië niet gewoon weg?", "Why doesn't Venice just sink?", ["Het staat op houten palen die onder water niet rotten", "Het staat op stalen palen", "Het staat op een betonnen plaat", "Het drijft"], ["It stands on wooden piles that don't rot under water", "It stands on steel piles", "It stands on a concrete slab", "It floats"]],
  ["bouwkunde", "Welke Belgische scheepslift tilt boten 73 m omhoog?", "Which Belgian boat lift raises boats 73 m?", ["Strépy-Thieu", "Ronquières", "Lanaye", "Wintam"]],
  ["bouwkunde", "Wat is een luchtboog?", "What's a flying buttress?", ["Een steunboog aan de buitenkant van een kathedraal", "Een boog in een ventilatiekanaal", "Een brug zonder pijlers", "Een boog van glas"], ["An external support arch on a cathedral", "An arch in an air duct", "A bridge with no piers", "A glass arch"]],
  ["bouwkunde", "Waarom is de Golden Gate Bridge oranje?", "Why is the Golden Gate Bridge orange?", ["Zodat schepen ze in de mist zien", "Die verf was goedkoper", "Als eerbetoon aan Nederland", "Het is roest"], ["So ships can see it in fog", "That paint was cheaper", "As a tribute to the Netherlands", "It's rust"]],
  ["bouwkunde", "Waarvoor dient de grote stalen bol bovenin Taipei 101?", "What's the huge steel ball at the top of Taipei 101 for?", ["Het zwaaien dempen", "Het gebouw verwarmen", "Water opslaan", "De antenne dragen"], ["Damping the sway", "Heating the building", "Storing water", "Holding the antenna"]],
  ["bouwkunde", "Hoe heet het deel van een gebouw dat alles op de grond overbrengt?", "What's the part of a building that transfers everything to the ground?", ["fundering", "dakgebinte", "gevel", "spouw"], ["foundation", "roof truss", "facade", "cavity"]],
  ["bouwkunde", "Waarom zit er een spouw in een buitenmuur?", "Why is there a cavity in an outer wall?", ["Voor isolatie en tegen vocht", "Om kabels te verbergen", "Om gewicht te besparen", "Voor de akoestiek"], ["For insulation and against damp", "To hide cables", "To save weight", "For acoustics"]],
  ["bouwkunde", "Wat is sterk in druk, maar zwak in trek?", "What's strong in compression but weak in tension?", ["Beton en steen", "Staal en koper", "Touw en kabel", "Rubber en hout"], ["Concrete and stone", "Steel and copper", "Rope and cable", "Rubber and wood"]],
  ["bouwkunde", "Welke landen verbindt de Kanaaltunnel?", "Which countries does the Channel Tunnel connect?", ["Frankrijk en Engeland", "België en Engeland", "Nederland en Engeland", "Frankrijk en Ierland"], ["France and England", "Belgium and England", "The Netherlands and England", "France and Ireland"]],
  ["bouwkunde", "Sinds wanneer is de Sagrada Família in aanbouw?", "Since when has the Sagrada Família been under construction?", ["1882", "1926", "1950", "1792"]],

  // ── Werktuigkunde ─────────────────────────────────────────────────────────
  ["werktuigkunde", "Wat heeft een dieselmotor niet?", "What does a diesel engine not have?", ["bougies", "zuigers", "een krukas", "kleppen"], ["spark plugs", "pistons", "a crankshaft", "valves"]],
  ["werktuigkunde", "Inlaat, compressie, arbeid en...?", "Intake, compression, power and...?", ["uitlaat", "ontsteking", "koeling", "smering"], ["exhaust", "ignition", "cooling", "lubrication"]],
  ["werktuigkunde", "Eén paardenkracht is ongeveer...", "One horsepower is about...", ["0,75 kW", "7,5 kW", "75 W", "1,5 kW"], ["0.75 kW", "7.5 kW", "75 W", "1.5 kW"]],
  ["werktuigkunde", "Waarvoor dient het differentieel in een auto?", "What's the differential in a car for?", ["De wielen in een bocht verschillend laten draaien", "De motor koelen", "Schakelen", "Remmen"], ["Letting the wheels turn at different speeds in a corner", "Cooling the engine", "Changing gear", "Braking"]],
  ["werktuigkunde", "Een klein tandwiel drijft een groot aan. Wat doet het koppel op het grote?", "A small gear drives a big one. What happens to the torque on the big one?", ["Het stijgt", "Het daalt", "Het blijft gelijk", "Het wordt nul"], ["It goes up", "It goes down", "It stays the same", "It drops to zero"]],
  ["werktuigkunde", "Het Carnotrendement tussen 300 K en 600 K is...", "The Carnot efficiency between 300 K and 600 K is...", ["50%", "100%", "200%", "25%"], null, ["1 − 300/600.", "1 − 300/600."]],
  ["werktuigkunde", "Waarom heeft een helikopter een staartrotor?", "Why does a helicopter have a tail rotor?", ["Anders draait de romp mee rond", "Om vooruit te gaan", "Om te remmen", "Voor extra lift"], ["Otherwise the body spins around", "To move forward", "To brake", "For extra lift"]],
  ["werktuigkunde", "Wie maakte de stoommachine veel zuiniger met een aparte condensor?", "Who made the steam engine much more efficient with a separate condenser?", ["James Watt", "Thomas Newcomen", "George Stephenson", "Rudolf Diesel"]],
  ["werktuigkunde", "Waar reed de eerste trein op het Europese vasteland (1835)?", "Where did the first train on continental Europe run (1835)?", ["Brussel-Mechelen", "Antwerpen-Gent", "Parijs-Versailles", "Amsterdam-Haarlem"], ["Brussels-Mechelen", "Antwerp-Ghent", "Paris-Versailles", "Amsterdam-Haarlem"]],
  ["werktuigkunde", "Waarom zijn treinwielen een beetje conisch?", "Why are train wheels slightly conical?", ["Zo stuurt de trein zichzelf in een bocht", "Tegen slijtage", "Om gewicht te sparen", "Tegen het lawaai"], ["So the train steers itself in curves", "Against wear", "To save weight", "Against noise"]],
  ["werktuigkunde", "Wat bepaalt de periode van een slinger (bij een kleine uitwijking)?", "What sets a pendulum's period (for small swings)?", ["De lengte en g", "De massa", "De beginsnelheid", "De kleur van het touw"], ["The length and g", "The mass", "The starting speed", "The colour of the string"]],
  ["werktuigkunde", "Luchtweerstand stijgt met...", "Air resistance grows with...", ["het kwadraat van de snelheid", "de snelheid", "de wortel van de snelheid", "het gewicht"], ["the square of the speed", "the speed", "the square root of the speed", "the weight"]],
  ["werktuigkunde", "In welke eenheid druk je een koppel uit?", "What's the unit of torque?", ["N·m", "N/m", "J/s", "kg·m"]],
  ["werktuigkunde", "Wat perst een turbo samen?", "What does a turbo compress?", ["De lucht die de motor in gaat", "De brandstof", "De olie", "De uitlaatgassen"], ["The air going into the engine", "The fuel", "The oil", "The exhaust gases"]],
  ["werktuigkunde", "F = m·a is...", "F = m·a is...", ["de tweede wet van Newton", "de eerste wet van Newton", "de wet van Hooke", "de wet van Pascal"], ["Newton's second law", "Newton's first law", "Hooke's law", "Pascal's law"]],
  ["werktuigkunde", "Waarover gaat de wet van Hooke?", "What is Hooke's law about?", ["De kracht van een veer", "De druk in een vloeistof", "De opwaartse kracht", "Wrijving"], ["The force of a spring", "Pressure in a fluid", "Buoyancy", "Friction"]],
  ["werktuigkunde", "Waarom drijft een stalen schip?", "Why does a steel ship float?", ["Het verplaatst evenveel water als het weegt", "Staal drijft", "De schroef houdt het omhoog", "Er zit helium in de romp"], ["It displaces its own weight in water", "Steel floats", "The propeller holds it up", "The hull is full of helium"]],
  ["werktuigkunde", "Welk onderdeel maakt van het op-en-neer van de zuigers een draaibeweging?", "Which part turns the pistons' up-and-down into rotation?", ["de krukas", "de nokkenas", "de versnellingsbak", "het differentieel"], ["the crankshaft", "the camshaft", "the gearbox", "the differential"]],

  // ── Materialen ────────────────────────────────────────────────────────────
  ["materialen", "Welk metaal was in de 19e eeuw duurder dan goud?", "Which metal was pricier than gold in the 19th century?", ["aluminium", "zilver", "titanium", "koper"], ["aluminium", "silver", "titanium", "copper"]],
  ["materialen", "Brons is...", "Bronze is...", ["koper met tin", "koper met zink", "ijzer met koolstof", "tin met lood"], ["copper with tin", "copper with zinc", "iron with carbon", "tin with lead"]],
  ["materialen", "Messing is...", "Brass is...", ["koper met zink", "koper met tin", "ijzer met chroom", "aluminium met koper"], ["copper with zinc", "copper with tin", "iron with chromium", "aluminium with copper"]],
  ["materialen", "Wat maakt roestvrij staal roestvrij?", "What makes stainless steel stainless?", ["chroom", "koolstof", "zink", "aluminium"], ["chromium", "carbon", "zinc", "aluminium"]],
  ["materialen", "Welk metaal heeft het hoogste smeltpunt?", "Which metal has the highest melting point?", ["wolfraam", "ijzer", "titanium", "platina"], ["tungsten", "iron", "titanium", "platinum"]],
  ["materialen", "Wat is het hardste natuurlijke materiaal?", "What's the hardest natural material?", ["diamant", "korund", "kwarts", "titanium"], ["diamond", "corundum", "quartz", "titanium"]],
  ["materialen", "Grafeen is...", "Graphene is...", ["één laag koolstofatomen", "een soort plastic", "grafiet met ijzer", "een keramiek"], ["a single layer of carbon atoms", "a kind of plastic", "graphite mixed with iron", "a ceramic"]],
  ["materialen", "Waarmee maakten onderzoekers in 2004 het eerste grafeen?", "What did researchers use to make the first graphene in 2004?", ["plakband", "een laser", "een meteoriet", "een kernreactor"], ["sticky tape", "a laser", "a meteorite", "a nuclear reactor"]],
  ["materialen", "Welke kunststof wordt het meest geproduceerd?", "Which plastic is produced the most?", ["polyethyleen", "pvc", "nylon", "teflon"], ["polyethylene", "PVC", "nylon", "Teflon"]],
  ["materialen", "Wat is het grote verschil tussen staal en gietijzer?", "What's the main difference between steel and cast iron?", ["De hoeveelheid koolstof", "De kleur", "De hoeveelheid chroom", "Gietijzer bevat geen ijzer"], ["The amount of carbon", "The colour", "The amount of chromium", "Cast iron contains no iron"]],
  ["materialen", "Waarom hebben vliegtuigramen afgeronde hoeken?", "Why do aircraft windows have rounded corners?", ["Scheuren beginnen in scherpe hoeken", "Het is mooier", "Je ziet meer", "Glas kan niet anders"], ["Cracks start in sharp corners", "It looks nicer", "You see more", "Glass can't be shaped otherwise"]],
  ["materialen", "Wat is vermoeiing bij een metaal?", "What's fatigue in a metal?", ["Breuk door vaak herhaalde belasting", "Roest door vocht", "Vervorming door warmte", "Slijtage door wrijving"], ["Failure from repeated loading", "Rust from moisture", "Deformation from heat", "Wear from friction"]],
  ["materialen", "Welk metaal geleidt elektriciteit het best?", "Which metal conducts electricity best?", ["zilver", "koper", "goud", "aluminium"], ["silver", "copper", "gold", "aluminium"]],
  ["materialen", "Hoeveel goud zit er in 18 karaat?", "How much gold is in 18 carat?", ["75%", "18%", "100%", "50%"]],
  ["materialen", "Wie vond kevlar uit?", "Who invented Kevlar?", ["Stephanie Kwolek", "Marie Curie", "Hedy Lamarr", "Rosalind Franklin"]],
  ["materialen", "In welke eenheid druk je mechanische spanning uit?", "What's the unit of mechanical stress?", ["pascal", "volt", "newton", "joule"]],
  ["materialen", "Wat zegt de elasticiteitsmodulus (Young) over een materiaal?", "What does Young's modulus tell you about a material?", ["Hoe stijf het is", "Hoe hard het is", "Hoe taai het is", "Hoe dicht het is"], ["How stiff it is", "How hard it is", "How tough it is", "How dense it is"]],
  ["materialen", "Welk metaal drijft op water?", "Which metal floats on water?", ["lithium", "aluminium", "magnesium", "titanium"]],

  // ── Geschiedenis ──────────────────────────────────────────────────────────
  ["geschiedenis", "Wie was de eerste Belg in de ruimte?", "Who was the first Belgian in space?", ["Dirk Frimout", "Frank De Winne", "Auguste Piccard", "Georges Lemaître"]],
  ["geschiedenis", "In welk jaar landde Apollo 11 op de maan?", "In what year did Apollo 11 land on the moon?", ["1969", "1965", "1972", "1961"]],
  ["geschiedenis", "Wie vond dynamiet uit?", "Who invented dynamite?", ["Alfred Nobel", "Thomas Edison", "Fritz Haber", "Ernest Solvay"]],
  ["geschiedenis", "Wie publiceerde in 1687 de Principia?", "Who published the Principia in 1687?", ["Isaac Newton", "Galileo Galilei", "Johannes Kepler", "René Descartes"]],
  ["geschiedenis", "Waar komt het woord 'robot' vandaan?", "Where does the word 'robot' come from?", ["Een Tsjechisch toneelstuk", "Een Japanse fabriek", "Een Amerikaanse film", "Het Oudgrieks"], ["A Czech play", "A Japanese factory", "An American film", "Ancient Greek"]],
  ["geschiedenis", "Welke Belg vond de saxofoon uit?", "Which Belgian invented the saxophone?", ["Adolphe Sax", "Zénobe Gramme", "Leo Baekeland", "Paul Otlet"]],
  ["geschiedenis", "Wat stond er in het eerste sms'je ooit (1992)?", "What did the very first text message say (1992)?", ["Merry Christmas", "Hello World", "Can you hear me?", "Testing 1 2 3"]],
  ["geschiedenis", "Welk land lanceerde Spoetnik?", "Which country launched Sputnik?", ["De Sovjet-Unie", "De VS", "China", "Frankrijk"], ["The Soviet Union", "The US", "China", "France"]],
  ["geschiedenis", "Van wie was de hand op de eerste röntgenfoto?", "Whose hand is on the first X-ray photo?", ["Van de vrouw van Röntgen", "Van Röntgen zelf", "Van Marie Curie", "Van Thomas Edison"], ["Röntgen's wife's", "Röntgen's own", "Marie Curie's", "Thomas Edison's"]],
  ["geschiedenis", "Wat was de allereerste computerbug?", "What was the very first computer bug?", ["Een mot in een relais", "Een tikfout in COBOL", "Een virus op een diskette", "Gemorste koffie"], ["A moth in a relay", "A typo in COBOL", "A virus on a floppy", "Spilled coffee"]],
  ["geschiedenis", "Wie zei als eerste dat het heelal uitdijt, nog voor Hubble?", "Who first said the universe is expanding, before Hubble?", ["Georges Lemaître", "Albert Einstein", "Edwin Hubble", "Stephen Hawking"], null, ["Een Leuvense prof, in 1927.", "A Leuven professor, in 1927."]],
  ["geschiedenis", "In welk jaar werd de universiteit van Leuven opgericht?", "In what year was the University of Leuven founded?", ["1425", "1834", "1517", "1968"]],
  ["geschiedenis", "Wat was het Mundaneum van Paul Otlet?", "What was Paul Otlet's Mundaneum?", ["Een gigantische papieren databank met miljoenen fiches", "Een sterrenwacht", "De eerste computer", "Een museum voor uitvindingen"], ["A giant paper database with millions of index cards", "An observatory", "The first computer", "A museum of inventions"]],
  ["geschiedenis", "Waarom ging de Mars Climate Orbiter in 1999 verloren?", "Why was the Mars Climate Orbiter lost in 1999?", ["Engelse en metrische eenheden door elkaar", "Een meteoriet", "Een computervirus", "Een kapot zonnepaneel"], ["Imperial and metric units mixed up", "A meteorite", "A computer virus", "A broken solar panel"]],
  ["geschiedenis", "Waar werd chloorgas in 1915 voor het eerst op grote schaal ingezet?", "Where was chlorine gas first used at scale in 1915?", ["Ieper", "Verdun", "De Somme", "Luik"], ["Ypres", "Verdun", "The Somme", "Liège"]],
  ["geschiedenis", "Wie bouwde in 1712 de eerste bruikbare stoommachine?", "Who built the first practical steam engine in 1712?", ["Thomas Newcomen", "James Watt", "Denis Papin", "George Stephenson"]],
  ["geschiedenis", "In welk jaar zonk de Titanic?", "In what year did the Titanic sink?", ["1912", "1905", "1918", "1921"]],
  ["geschiedenis", "Op welk adres staat de allereerste website nog online?", "At which address is the very first website still online?", ["info.cern.ch", "www.web.com", "home.mit.edu", "first.w3.org"]],

  // ── Leuven ────────────────────────────────────────────────────────────────
  ["leuven", "Hoeveel keer brandde de Leuvense universiteitsbibliotheek af?", "How many times did Leuven's university library burn down?", ["Twee keer", "Eén keer", "Drie keer", "Nooit"], ["Twice", "Once", "Three times", "Never"], ["In 1914 en in 1940.", "In 1914 and in 1940."]],
  ["leuven", "Hoe heet het beeldje dat kennis (of iets anders) in zijn hoofd giet?", "What's the statue pouring knowledge (or something else) into its head called?", ["Fonske", "Manneken Pis", "De Kotmadam", "Mercator"], ["Fonske", "Manneken Pis", "The Kotmadam", "Mercator"]],
  ["leuven", "Welk bier wordt in Leuven gebrouwen?", "Which beer is brewed in Leuven?", ["Stella Artois", "Jupiler", "Duvel", "Westmalle"]],
  ["leuven", "Waar zit de faculteit ingenieurswetenschappen vooral?", "Where is the engineering faculty mainly based?", ["Arenberg in Heverlee", "Gasthuisberg", "Het Sint-Jacobsplein", "Kessel-Lo"], ["Arenberg in Heverlee", "Gasthuisberg", "Sint-Jacobsplein", "Kessel-Lo"]],
  ["leuven", "Hoeveel beelden staan er aan de gevel van het Leuvense stadhuis?", "How many statues are on the facade of Leuven's town hall?", ["236", "100", "365", "52"]],
  ["leuven", "Welke Leuvense prof bedacht het 'oeratoom', het begin van de oerknal?", "Which Leuven professor came up with the 'primeval atom', the start of the Big Bang idea?", ["Georges Lemaître", "Andreas Vesalius", "Justus Lipsius", "Erasmus"]],
  ["leuven", "Wat noemt men 'de langste toog van Europa'?", "What's called 'the longest bar in Europe'?", ["De Oude Markt", "De Naamsestraat", "Het Ladeuzeplein", "De Bondgenotenlaan"], ["The Oude Markt", "Naamsestraat", "Ladeuzeplein", "Bondgenotenlaan"]],
  ["leuven", "Welk onderzoekscentrum voor chips zit in Leuven?", "Which chip research centre is in Leuven?", ["imec", "CERN", "SCK CEN", "ASML"]],
  ["leuven", "Waarheen trok de Franstalige universiteit na 1968?", "Where did the French-speaking university move after 1968?", ["Louvain-la-Neuve", "Namen", "Brussel", "Luik"], ["Louvain-la-Neuve", "Namur", "Brussels", "Liège"]],
  ["leuven", "Welke rivier stroomt door Leuven?", "Which river flows through Leuven?", ["De Dijle", "De Demer", "De Zenne", "De Schelde"], ["The Dijle", "The Demer", "The Senne", "The Scheldt"]],
  ["leuven", "Wat staat in Leuven op de werelderfgoedlijst van UNESCO?", "What in Leuven is on UNESCO's World Heritage list?", ["Het Groot Begijnhof", "Het Arenbergkasteel", "Het station", "Het Fonske"], ["The Groot Begijnhof", "Arenberg castle", "The station", "Fonske"]],
  ["leuven", "Welk schilderij van Dirk Bouts hangt in de Sint-Pieterskerk?", "Which Dirk Bouts painting hangs in St Peter's Church?", ["Het Laatste Avondmaal", "De Nachtwacht", "Het Lam Gods", "De Boerenbruiloft"], ["The Last Supper", "The Night Watch", "The Ghent Altarpiece", "The Peasant Wedding"]],
  ["leuven", "In welk jaar opende het station van Leuven?", "In what year did Leuven station open?", ["1837", "1901", "1958", "1825"]],
  ["leuven", "Wie stichtte in 1517 het Collegium Trilingue in Leuven?", "Who founded the Collegium Trilingue in Leuven in 1517?", ["Erasmus", "Mercator", "Vesalius", "Lipsius"]],
  ["leuven", "Welke paus was eerst prof en rector in Leuven?", "Which pope was first a professor and rector in Leuven?", ["Adrianus VI", "Johannes Paulus II", "Martinus V", "Franciscus"], ["Adrian VI", "John Paul II", "Martin V", "Francis"]],
  ["leuven", "Aan welk plein staat de bib met de beiaard?", "On which square is the library with the carillon?", ["Het Ladeuzeplein", "De Oude Markt", "Het Martelarenplein", "De Grote Markt"], ["Ladeuzeplein", "Oude Markt", "Martelarenplein", "Grote Markt"]],
];

export const QUIZVRAGEN: Vraag[] = RIJEN.map(([topic, nl, en, nlOpts, enOpts, why], index) => ({
  id: `q${String(index + 1).padStart(3, "0")}`,
  topic,
  nl: [nl, ...nlOpts],
  en: [en, ...(enOpts ?? nlOpts)],
  ...(why ? { why: { nl: why[0], en: why[1] } } : {}),
}));

/** Voor wie nog de oude naam gebruikt. */
export type QuizVraag = Vraag;
