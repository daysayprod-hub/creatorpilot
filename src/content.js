// Server-side game content. Answers never leave the server for verified games.
// q: [en, ru], o: [[en options],[ru options]], a: correct index (same order in both languages).
export const QUIZ = [
  { q: ["What is the capital of Australia?", "Какая столица Австралии?"], o: [["Sydney", "Canberra", "Melbourne", "Perth"], ["Сидней", "Канберра", "Мельбурн", "Перт"]], a: 1 },
  { q: ["How many continents are there?", "Сколько континентов на Земле?"], o: [["5", "6", "7", "8"], ["5", "6", "7", "8"]], a: 2 },
  { q: ["Which planet is known as the Red Planet?", "Какую планету называют Красной?"], o: [["Venus", "Mars", "Jupiter", "Mercury"], ["Венера", "Марс", "Юпитер", "Меркурий"]], a: 1 },
  { q: ["What is H2O commonly called?", "Как обычно называют H2O?"], o: [["Salt", "Hydrogen", "Water", "Oxygen"], ["Соль", "Водород", "Вода", "Кислород"]], a: 2 },
  { q: ["Who painted the Mona Lisa?", "Кто написал «Мону Лизу»?"], o: [["Michelangelo", "Leonardo da Vinci", "Raphael", "Van Gogh"], ["Микеланджело", "Леонардо да Винчи", "Рафаэль", "Ван Гог"]], a: 1 },
  { q: ["What is the largest ocean?", "Какой океан самый большой?"], o: [["Atlantic", "Indian", "Arctic", "Pacific"], ["Атлантический", "Индийский", "Северный Ледовитый", "Тихий"]], a: 3 },
  { q: ["How many days are in a leap year?", "Сколько дней в високосном году?"], o: [["364", "365", "366", "367"], ["364", "365", "366", "367"]], a: 2 },
  { q: ["Which gas do plants absorb from the air?", "Какой газ растения поглощают из воздуха?"], o: [["Carbon dioxide", "Nitrogen", "Helium", "Methane"], ["Углекислый газ", "Азот", "Гелий", "Метан"]], a: 0 },
  { q: ["What is the square root of 144?", "Чему равен квадратный корень из 144?"], o: [["10", "11", "12", "14"], ["10", "11", "12", "14"]], a: 2 },
  { q: ["Which is the longest river in Europe?", "Какая река самая длинная в Европе?"], o: [["Danube", "Volga", "Rhine", "Seine"], ["Дунай", "Волга", "Рейн", "Сена"]], a: 1 },
  { q: ["How many players are on a football (soccer) team on the pitch?", "Сколько игроков одной команды на поле в футболе?"], o: [["9", "10", "11", "12"], ["9", "10", "11", "12"]], a: 2 },
  { q: ["What is the chemical symbol for gold?", "Какой химический символ у золота?"], o: [["Go", "Gd", "Au", "Ag"], ["Go", "Gd", "Au", "Ag"]], a: 2 },
  { q: ["Which country has the city of Kyoto?", "В какой стране находится город Киото?"], o: [["China", "Japan", "Korea", "Thailand"], ["Китай", "Япония", "Корея", "Таиланд"]], a: 1 },
  { q: ["Which organ pumps blood through the body?", "Какой орган качает кровь по телу?"], o: [["Liver", "Lungs", "Heart", "Kidney"], ["Печень", "Лёгкие", "Сердце", "Почка"]], a: 2 },
  { q: ["What is the freezing point of water in Celsius?", "При какой температуре по Цельсию замерзает вода?"], o: [["0", "10", "-10", "32"], ["0", "10", "-10", "32"]], a: 0 },
  { q: ["Who wrote 'Romeo and Juliet'?", "Кто написал «Ромео и Джульетту»?"], o: [["Dickens", "Shakespeare", "Tolstoy", "Goethe"], ["Диккенс", "Шекспир", "Толстой", "Гёте"]], a: 1 },
  { q: ["Which is the smallest prime number?", "Какое наименьшее простое число?"], o: [["0", "1", "2", "3"], ["0", "1", "2", "3"]], a: 2 },
  { q: ["What does 'www' stand for?", "Как расшифровывается «www»?"], o: [["World Wide Web", "Web World Wide", "Wide World Web", "World Web Window"], ["World Wide Web", "Web World Wide", "Wide World Web", "World Web Window"]], a: 0 },
  { q: ["Which planet has the most prominent rings?", "У какой планеты самые заметные кольца?"], o: [["Mars", "Saturn", "Earth", "Neptune"], ["Марс", "Сатурн", "Земля", "Нептун"]], a: 1 },
  { q: ["How many minutes are in two hours?", "Сколько минут в двух часах?"], o: [["90", "100", "120", "140"], ["90", "100", "120", "140"]], a: 2 },
  { q: ["Which language has the most native speakers?", "На каком языке больше всего носителей?"], o: [["English", "Spanish", "Mandarin Chinese", "Hindi"], ["Английский", "Испанский", "Китайский (мандарин)", "Хинди"]], a: 2 },
  { q: ["What is the hardest natural material?", "Какой природный материал самый твёрдый?"], o: [["Iron", "Diamond", "Quartz", "Granite"], ["Железо", "Алмаз", "Кварц", "Гранит"]], a: 1 },
  { q: ["In which year did the first Moon landing happen?", "В каком году была первая высадка на Луну?"], o: [["1959", "1965", "1969", "1975"], ["1959", "1965", "1969", "1975"]], a: 2 },
  { q: ["Which animal is the largest on Earth?", "Какое животное самое большое на Земле?"], o: [["African elephant", "Blue whale", "Giraffe", "Great white shark"], ["Африканский слон", "Синий кит", "Жираф", "Большая белая акула"]], a: 1 },
];
// Accepted answers per language (lowercase, trimmed).
export const RIDDLES = [
  { q: ["What has keys but can't open locks?", "Что имеет клавиши, но не открывает замки?"], a: [["piano", "keyboard"], ["пианино", "клавиатура", "рояль"]] },
  { q: ["The more you take, the more you leave behind. What am I?", "Чем больше берёшь, тем больше оставляешь. Что это?"], a: [["footsteps", "steps"], ["следы", "шаги"]] },
  { q: ["What can you catch but not throw?", "Что можно поймать, но нельзя бросить?"], a: [["cold", "a cold"], ["простуда", "насморк"]] },
  { q: ["What gets wetter the more it dries?", "Что становится мокрее, чем больше сушит?"], a: [["towel", "a towel"], ["полотенце"]] },
  { q: ["What has hands but can't clap?", "Что имеет стрелки, но не может хлопать?"], a: [["clock", "a clock", "watch"], ["часы"]] },
  { q: ["What goes up but never comes down?", "Что поднимается, но никогда не опускается?"], a: [["age", "your age"], ["возраст"]] },
  { q: ["What has a neck but no head?", "Что имеет горлышко, но не имеет головы?"], a: [["bottle", "a bottle"], ["бутылка"]] },
  { q: ["I speak without a mouth and hear without ears. What am I?", "Говорю без рта, слышу без ушей. Что я?"], a: [["echo", "an echo"], ["эхо"]] },
  { q: ["What has one eye but can't see?", "Что имеет ушко, но не слышит?"], a: [["needle", "a needle"], ["иголка", "игла"]] },
  { q: ["What can fill a room but takes up no space?", "Что может заполнить комнату, но не занимает места?"], a: [["light", "air"], ["свет", "воздух"]] },
];
export const ACHIEVEMENTS = {
  first_game: { en: "First game played", ru: "Первая игра" },
  perfect_quiz: { en: "Perfect quiz (10/10)", ru: "Идеальная викторина (10/10)" },
  points_100: { en: "100 points", ru: "100 очков" },
  points_500: { en: "500 points", ru: "500 очков" },
  riddle_master: { en: "5 riddles solved", ru: "5 загадок решено" },
  daily_hero: { en: "All daily tasks in a day", ru: "Все задания дня" },
  first_post: { en: "First community post", ru: "Первая публикация" },
};
export const DAILY = ["quiz", "riddle", "math"];
export const COMMUNITIES = ["general", "ai", "work", "learning", "creative", "games", "life"];
