// Vocabulary for the free in-browser image description (CLIP zero-shot).
// Each entry: [English prompt for the model, German title]. The model compares
// the image with every prompt; the best subject (plus an optional condition
// such as "bei Nacht") becomes a 2–3 word German title.
export const SUBJECTS = [
  // landscapes and nature
  ['a snowy village', 'Verschneites Dorf'], ['a snowy forest', 'Winterwald'], ['snowy mountains', 'Schneeberge'],
  ['a mountain range', 'Bergkette'], ['a mountain lake', 'Bergsee'], ['a waterfall', 'Wasserfall'],
  ['a river in a valley', 'Flusstal'], ['a calm lake', 'Stiller See'], ['a forest', 'Wald'],
  ['a dense jungle', 'Dschungel'], ['a cherry blossom forest', 'Kirschblütenwald'], ['autumn trees', 'Herbstwald'],
  ['a flower meadow', 'Blumenwiese'], ['rolling green hills', 'Grüne Hügel'], ['a desert with dunes', 'Wüstendünen'],
  ['a canyon', 'Schlucht'], ['a sandy beach', 'Sandstrand'], ['the ocean', 'Offenes Meer'], ['ocean waves', 'Meereswellen'],
  ['a tropical island', 'Tropeninsel'], ['a coral reef underwater', 'Korallenriff'], ['an underwater scene', 'Unterwasserwelt'],
  ['a cave', 'Höhle'], ['a glowing cave with crystals', 'Kristallhöhle'], ['a lush cave with plants', 'Grüne Höhle'],
  ['a swamp', 'Sumpf'], ['a mushroom forest', 'Pilzwald'], ['an ice landscape', 'Eislandschaft'],
  ['a volcano with lava', 'Vulkan'], ['a field of lava', 'Lavafeld'], ['a starry night sky', 'Sternenhimmel'],
  ['the milky way', 'Milchstraße'], ['the northern lights', 'Nordlichter'], ['clouds in the sky', 'Wolkenhimmel'],
  ['a sunset over the sea', 'Meer im Abendrot'], ['a field of wheat', 'Weizenfeld'], ['a lavender field', 'Lavendelfeld'],
  ['a bamboo forest', 'Bambuswald'], ['a single tree', 'Einsamer Baum'], ['a floating island in the sky', 'Schwebende Insel'],
  ['the moon', 'Mond'], ['outer space with planets', 'Weltall'], ['a rainbow', 'Regenbogen'],
  // buildings and places
  ['a cozy wooden cabin', 'Gemütliche Hütte'], ['a cottage with a garden', 'Landhaus'], ['a village', 'Dorf'],
  ['a medieval castle', 'Burg'], ['a fantasy castle', 'Märchenschloss'], ['a tower', 'Turm'], ['a lighthouse', 'Leuchtturm'],
  ['a windmill', 'Windmühle'], ['a bridge', 'Brücke'], ['a temple', 'Tempel'], ['a japanese temple', 'Japanischer Tempel'],
  ['ancient ruins', 'Alte Ruinen'], ['a church', 'Kirche'], ['a harbor with boats', 'Hafen'], ['a ship at sea', 'Schiff'],
  ['a city skyline', 'Stadtsilhouette'], ['a city street', 'Stadtstraße'], ['a city at night with lights', 'Lichter der Stadt'],
  ['a train', 'Zug'], ['a railway track', 'Bahngleise'], ['a road through the landscape', 'Landstraße'],
  ['a garden', 'Garten'], ['a farm with fields', 'Bauernhof'], ['a market', 'Marktplatz'],
  // interiors
  ['a cozy living room', 'Gemütliches Wohnzimmer'], ['a bedroom', 'Schlafzimmer'], ['a kitchen', 'Küche'],
  ['a library with books', 'Bibliothek'], ['a room with a fireplace', 'Kaminzimmer'], ['a greenhouse', 'Gewächshaus'],
  ['a workshop', 'Werkstatt'], ['a window with a view', 'Fensterblick'], ['a cafe', 'Café'],
  // creatures and objects
  ['a cat', 'Katze'], ['a dog', 'Hund'], ['a fox', 'Fuchs'], ['a wolf', 'Wolf'], ['a horse', 'Pferd'], ['a bird', 'Vogel'],
  ['a fish', 'Fisch'], ['a bee', 'Biene'], ['a panda', 'Panda'], ['an axolotl', 'Axolotl'], ['a turtle', 'Schildkröte'],
  ['a dragon', 'Drache'], ['a monster', 'Monster'], ['a zombie', 'Zombie'], ['a person standing', 'Person'],
  ['a group of people', 'Menschengruppe'], ['a portrait of a face', 'Porträt'], ['a character', 'Spielfigur'],
  ['a sword', 'Schwert'], ['a treasure chest', 'Schatztruhe'], ['diamonds and gems', 'Edelsteine'], ['food on a table', 'Essen'],
  ['a cup of coffee', 'Kaffee'], ['a car', 'Auto'], ['a campfire', 'Lagerfeuer'], ['lanterns', 'Laternen'],
  ['a portal', 'Portal'], ['flowers', 'Blumen'], ['a pumpkin', 'Kürbis'], ['a christmas tree', 'Weihnachtsbaum'],
  // abstract
  ['an abstract pattern', 'Abstraktes Muster'], ['a colorful gradient', 'Farbverlauf'], ['geometric shapes', 'Geometrie'],
  ['a minimal background', 'Minimal'], ['pixel art', 'Pixelkunst'], ['text and a logo', 'Schriftzug'],
];

// Added only when it is clearly visible and the subject is a single word.
export const CONDITIONS = [
  ['a photo taken in daylight', ''],
  ['a photo taken at night', 'bei Nacht'],
  ['a photo taken at sunset', 'im Abendrot'],
  ['a photo taken in fog', 'im Nebel'],
  ['a photo taken in the rain', 'im Regen'],
  ['a photo taken in snow', 'im Schnee'],
];

// Prompt ensemble: each subject is described in several ways and averaged,
// which makes CLIP noticeably more reliable (also for game screenshots).
export const TEMPLATES = ['a photo of {}', 'a painting of {}', 'a screenshot of a video game showing {}', 'a 3d render of {}', 'a wallpaper of {}'];
