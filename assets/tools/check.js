// Looks for words in comments and captions that could make a poor impression. A port of the app's TextCheck.swift: keep the
// two the same. Runs in the browser and sends nothing anywhere. The word list comes from check-words-en.json.
(() => {
  "use strict";

  const TOPICS = [
    { id: "language", title: "Strong language" },
    { id: "sexual", title: "Sexual content" },
    { id: "drinking", title: "Drinking" },
    { id: "drugs", title: "Drugs and vaping" },
    { id: "threats", title: "Threats" },
    { id: "slurs", title: "Slurs" },
    { id: "work", title: "Work and school" },
    { id: "politics", title: "Politics" },
  ];
  const STANDARD = TOPICS.map(topic => topic.id).filter(id => id !== "politics");
  const RANK = new Map(TOPICS.map((topic, index) => [topic.id, index]));
  const HARMLESS = "harmless";
  const SHORTEST_TAG = 7;

  // MARK: Characters
  // Swift counts what a reader sees as one character, so text is taken apart the same way here.

  const segmenter = globalThis.Intl?.Segmenter ? new Intl.Segmenter("en", { granularity: "grapheme" }) : null;
  /** Nothing in here joins with its neighbour, so each code point is one character and the slow segmenter isn't needed. */
  const SIMPLE = /^[\0-\x0c\x0e-\u02ff\u2010-\u2027\u{1F300}-\u{1F3FA}\u{1F400}-\u{1F64F}\u{1F900}-\u{1F9FF}]*$/u;
  const ASCII = /^[\0-\x0c\x0e-\x7f]*$/;

  function characters(text) {
    if (ASCII.test(text)) return text.split("");
    if (SIMPLE.test(text)) return [...text];
    if (segmenter) return Array.from(segmenter.segment(text), part => part.segment);
    return text.match(/\r\n|\P{M}(?:[\p{M}\u200c\u{1F3FB}-\u{1F3FF}]|\u200d\p{Extended_Pictographic}?)*|\p{M}/gu) ?? [];
  }

  const isASCIILetter = code => (code >= 97 && code <= 122) || (code >= 65 && code <= 90);
  const isLetter = c => { const code = c.charCodeAt(0); return code < 128 ? isASCIILetter(code) : /^\p{Alphabetic}/u.test(c); };
  const isNumber = c => { const code = c.charCodeAt(0); return code < 128 ? code >= 48 && code <= 57 : /^\p{N}/u.test(c); };
  const isSpace = c => /^\p{White_Space}/u.test(c);
  const isPartOfWord = c => isLetter(c) || isNumber(c) || c === "_" || c === "$" || c === "!" || c === "@" || c === "*";

  /** Fancy letters such as "𝓯" have no other case, and Swift then calls them both upper and lower case. */
  function cases(c) {
    const code = c.charCodeAt(0);
    if (code < 128) return isASCIILetter(code) ? (code >= 97 ? "lower" : "upper") : "";
    const same = c.normalize(), staysUp = c.toUpperCase().normalize() === same, staysLow = c.toLowerCase().normalize() === same;
    const isCased = /^\p{Cased}$/u.test(c) || !staysUp || !staysLow;
    const upper = /^\p{Uppercase}$/u.test(c) || (staysUp && isCased), lower = /^\p{Lowercase}$/u.test(c) || (staysLow && isCased);
    return upper === lower ? "" : upper ? "upper" : "lower";
  }

  /** Lowercase, without accents and without fancy lettering. Like Apple's folding, accents only go from Latin, Greek and Cyrillic. */
  function fold(text) {
    if (ASCII.test(text)) return text.toLowerCase();
    let result = "", dropsMarks = false;
    for (const c of text.normalize("NFKC")) {
      if (dropsMarks && /^\p{Grapheme_Extend}$/u.test(c)) continue;
      const base = String.fromCodePoint(c.normalize("NFD").codePointAt(0));
      dropsMarks = base.codePointAt(0) < 0x510;
      result += (dropsMarks ? base : c).toLowerCase().replace("ß", "ss").replace("ς", "σ");
    }
    return result;
  }

  const hasAccents = text => !ASCII.test(text) && /\p{Mn}/u.test(text.normalize("NFKC").normalize("NFD"));

  // MARK: Language
  // The app asks Apple's language recognizer. This only answers "plainly not English", from the small words every sentence
  // needs. For a language that shares a word with English ("die", "no"), that word says nothing either way.

  const wordSet = text => new Set(fold(text).split(/\s+/).filter(Boolean));
  const ENGLISH = wordSet(`
    the a an and or but if so as at by for from in into of off on out over to up with about after again all also always am any
    are around back be because been before being best better can cant cause come could day did didnt do does doesnt doing done
    dont down even ever every feel first found get gets getting girl give go goes going gonna good got gotta great guy had has
    have havent he hell her here hes him his hot how i id ill im is isnt it its ive just keep know last let lets life like
    literally little live lol look looks love made make makes man many may me mean men more most much must my need never new
    nice night no not nothing now off oh ok okay old omg one only other our own people please pretty real really right said
    same say see she shes should show some someone something still stop such sure take tell than thank thanks that thats their
    them then there these they theyre thing things think this those thought time today tonight too try two u until ur us use
    very video wait wanna want wants was wasnt watch way we well went were what whats when where which while who why will
    wish wont work world would yall yeah year yes yet you your youre yours
    aint ass baby bad bestie bet big boy bro bruh cool crazy cuz da damn dat dawg dead dis dude eat end family favorite food
    fr friend friends fuck fucking funny fun game god guys happy hard haha hate head high hope house idk ikr job kinda lmao
    lmfao long look mad miss mom money mood music n nah ngl nobody part party periodt phone pic plz post queen rip rn sad
    school shit sick sis sleep slay smh song song sorry st stay stuff tbh team tf thru til tho tired tryna vibe vibes wtf ya
    yo yup lit mid sus cap era iconic outfit song vs wit weekend summer free car home hair face eyes hand true wrong yesterday
  `);
  const OTHERS = [
    // Spanish
    `el la los las un una unos unas de del al que y e o en es son esta estan estoy este esto eso esa ese con por para pero como
     mas muy no si se me te mi tu su nos lo le les ya hay fue ser soy eres estar tengo tiene tienes quiero quiere puede hace
     hacer todo todos toda todas nada cuando donde porque tambien aqui ahi hoy siempre nunca mucho mucha bien asi solo q pq xq
     jaja jajaja jajajaja gusta gracias dios amo vamos voy eso cada desde hasta sin sobre mejor ella ellos dia mis tus sus eh
     nadie alguien quien ahora bueno buena vida amor feliz verdad encanta hermosa hermoso linda lindo mio cosa gente casa han
     ha he estaba era sea mismo otra otro ni sabe saben digo dice dijo parece creo favor feliz ojala saludos
     mama papa hermana hermano amiga amigo mujer hombre nombre cancion video cara risa ropa fuerte unico primera vez ese esos esas
     estos estas nuestro nuestra algo alguna algun somos eran tenia hizo dicen mira oye jajajajaja comida perro gato trabajo noche`,
    // Portuguese
    `o a os as um uma de do da dos das em no na nos nas que e eh com por para pra pro mas mais muito muita nao sim se me te meu
     minha seu sua eu voce vc vcs voces ele ela eles isso isto esse essa este esta estou sou foi ser tem tenho quero ta to tava
     quando onde porque pq tambem tbm aqui hoje sempre nunca tudo todo todos nada bem so ja ate como gente cara mano kkk kkkk
     kkkkk kkkkkk obrigado obrigada amo adoro linda lindo demais agora dia vou vai fazer faz ainda sem sobre melhor ao pelo pela
     nossa amor amei meus minhas quem qual cada depois ver vida saudade gostei pessoa mesmo era sao ter queria acho
     dessa desse deste desta nessa nesse esses essas aquele aquela preciso amiga amigo mulher homem menina menino mae pai irma
     musica filho filha casa noite trabalho alguem ninguem nunca igual vontade rindo socorro perfeito perfeita certeza`,
    // French
    `le la les un une des de du au aux et ou en est sont suis es que qui quoi dans pour par sur avec sans pas ne plus tres trop
     je tu il elle on nous vous ils elles ce cette ces cet mon ma mes ton ta tes son sa ses leur moi toi lui se si mais comme
     quand cest jai jsuis chui jsp mdr ptdr tout tous toute toutes bien aussi fait faire etait ete avoir etre meme rien jamais
     toujours encore merci aime jaime jadore cetait ya faut peut veux va vais voir trop belle beau vie jour oui non ca deja
     donc parce apres avant chez alors quel quelle grave genre vraiment bonne bon ici mdrr quil jetais dun dune lon nest
     quelquun devant chanson musique video fille mec gens temps monde chose choses heureux coeur mere pere soeur frere peu dire
     dit suis sera serait peux doit faudrait besoin envie juste magnifique incroyable hier demain soir matin`,
    // German
    `der die das den dem des ein eine einen einem einer und oder aber nicht ist sind war bin bist hat habe haben hab ich du er
     sie es wir ihr mich mir dich dir uns euch mein meine meinen meiner meinem dein deine sein seine mit von zu zum zur auf
     fur im am an aus bei nach uber unter vor so wie was wer wo wenn dass weil auch noch nur schon mal immer nie sehr mehr
     alles alle nichts kein keine doch jetzt heute morgen hier da dann ja nein kann muss will wird werden wurde gut ganz
     echt bitte danke liebe lieb leben einfach geht gibt man als bis hatte ware wieder nen ne denn sich viel schon digga
     warum ihn ihm ihnen ihre ihren diese dieser dieses welche etwas jemand niemand lustig schon schone neue neuen freund freunde
     mutter vater bruder schwester leute lied hund katze arbeit schule tag nacht genau wirklich endlich vielleicht konnte`,
    // Italian
    `il lo la i gli le un una uno di del della dei delle dello al alla ai alle in nel nella da dal con per su tra e ed o che
     chi non piu ma se mi ti ci vi si io tu lui lei noi loro mio mia miei tuo tua suo sua questo questa quello quella sono sei
     siamo ho hai ha abbiamo hanno era essere fare fatto molto tanto troppo tutto tutti tutta anche come quando dove perche
     cosa sempre mai ancora oggi solo cosi bene bello bella bellissimo bellissima grazie amore vita ragazzi voglio posso devo
     anni gia qui adesso poi niente ogni senza sto sta amo piace ce cera dopo mamma giorno
     ridere vacanza bisogno canzone amico amica fratello sorella lavoro scuola casa notte sera mattina davvero proprio uguale
     stupendo stupenda cazzo raga nostro nostra vostro quanto quanta fa va vado vuole dice detto visto`,
    // Dutch
    `de het een en of maar niet geen is zijn was waren ben bent heb hebt heeft hebben had ik jij je hij zij ze wij we jullie
     mij me jou hem haar ons mijn jouw dit dat deze die er hier daar met van voor op in aan bij uit om te naar over als dan ook
     nog wel al zo hoe wat wie waar waarom wanneer omdat heel veel meer alles niets iemand gewoon echt mooi leuk lekker goed
     vandaag morgen altijd nooit nu ja nee kan moet wil gaat gaan ga doen maken weer dus want zou toch even word wordt lief
     hard lachen zien kijk kijken liedje vriend vriendin moeder vader broer zus mensen school werk dag nacht grappig precies
     misschien eindelijk helemaal alleen beetje iets elke hele`,
    // Indonesian and Malay
    `yang yg dan di ke dari ini itu ada adalah aku saya kamu kau dia kita kami mereka gue gua gw lu tidak tak gak ga nggak ngga
     engga bukan bisa mau udah sudah udh belum akan lagi juga sama dengan dgn untuk utk buat kalau kalo karena karna tapi tp
     atau apa siapa kenapa gimana bagaimana banget bgt sangat aja saja nih sih dong kok deh lah kan ya nya semua orang hari
     jadi jd masih pernah sekali seperti kayak kek bagus cantik suka cinta terima kasih makasih kak bang anak hidup malam wkwk
     lucu lagu lagunya judul judulnya ngakak nangis ketawa teman temen rumah makan tidur sekolah kerja keren sedih capek
     besok kemarin sampai sampe dulu dong mana kapan ibu ayah orangnya videonya
     wkwkwk wkwkwkwk gitu gini punya nak dah pun macam je baru cuma pas liat lihat`,
    // Turkish
    `bir bu su o ve ile de da ki mi mu icin ama cok ne nasil neden niye kim ben sen biz siz onlar bana sana beni seni benim
     senin onun bunu var yok degil gibi daha en her hic sey seyi zaman simdi bugun sonra once kadar ya evet hayir iyi guzel
     tamam olarak oldu olsun olan olur oluyor ediyor etti yapma nerede artik bile sadece hep butun tum askim abi kanka
     tesekkurler seviyorum istiyorum diye cunku yani biri kendi ayni insan insanlar gun lan hala mı mısın misin değil
     komik gulmekten sarki anne baba kardes arkadas arkadaslar kiz erkek adam okul gece sabah kadın bayıldım super harika
     oldum öldüm biliyorum bilmiyorum yapıyor aynen valla abla hocam`,
    // Polish
    `i w z na do nie to jest sie że ze jak co ale tak za po od dla czy ten ta te tego tej ja ty on ona my wy oni mnie mi ci cie
     go jej ich moj moja moje twoj byl byla bylo byc sa mam masz ma juz tylko jeszcze bardzo tez kiedy gdzie dlaczego bo gdy
     jestem jestes wszystko nic nigdy zawsze dzisiaj dzis teraz przez przed przy pod nad o u a kocham dziekuje dzieki super
     dobrze moze mozna chce wiem kto ktory ktora tym tak no byc piekne ludzie zycie rok
     zrobil zrobila piekny ladnie ladna smieszne piosenka mama tata siostra brat dzien noc praca szkola wlasnie naprawde
     troche chyba nawet kazdy cos ktos takie taki taka swoje swoj moge musze lubie`,
    // Vietnamese, also without its accents
    `và là của có không được một những cho trong với này đó các người mình tôi em anh chị bạn nó ơi đi đã đang sẽ rất quá cũng
     nhưng thì mà nếu khi như lại ra vào lên xuống ở từ đến nhiều gì sao vì yêu nhớ thương đẹp hay lắm luôn rồi nữa thôi chỉ
     trời ngon nhìn xem nghe bài hát nhà ăn ngủ mẹ bố con cười khóc vui buồn đâu nào ấy nha nhé nhỉ thật
     ai còn biết muốn làm khong nhung minh cua duoc nguoi biet muon roi lam qua dep yeu thuong nhieu trong ngay hôm nay`,
    // Swedish, Danish and Norwegian
    `och och att det en ett ar jag du han hon vi ni de dem den som pa i av for med till inte ikke men om sa har hade var
     varit blir blev ska skulle kan nar dar har min mitt mina din ditt sin sig mig dig oss er alla allt bara ocksa mycket
     mer an nu igen idag aldrig alltid vad varfor hur eller efter fran under over bra ju ingen inga nagot nagon tack ja nej
     og at er jeg det til på så ikke hvad hva hvor hvorfor med af fra jer mig meg deg dig sig være vaere bliver blir har
     skal vil meget veldig også bare aldri noget noe ingen tak takk når kjempe gå går god älskar elsker hej
     rolig roligt fin fint snygg sjukt helt lite sjov morsom sang låt mamma pappa vän venner dag natt nat skola jobb hjem
     hemma någon din dine mina vill kommer säger ser finns sådan altså alltså`,
    // Tagalog
    `ang ng mga sa na ay at si ni kay ako ko mo ka ikaw siya niya sya nya kami tayo sila namin natin nila akin atin iyo ito yan
     yun yung iyon dito diyan doon hindi di wala walang may meron pa po naman lang nga ba din rin kasi pero kung para kapag
     pag habang ano bakit paano saan sino kailan lahat talaga sobra sobrang ganda gusto mahal kita salamat araw buhay tao
     isang mas parang yata sana eh kayo nyo niyo nung noong dahil pala grabe haha ganito ganyan maganda
     jowa tawa iyak ulit bagay galing nakakatawa kanta pangit bahay kaibigan nanay tatay kapatid tulog kain bukas kahapon
     ngayon palagi parehas pareho gustong talagang magkano pogi`,
  ].map(wordSet);
  /** For each word the languages it belongs to, as bits. */
  const SMALL_WORDS = new Map();
  OTHERS.forEach((words, index) => {
    for (const word of words) SMALL_WORDS.set(word, (SMALL_WORDS.get(word) ?? 0) | (1 << index));
  });

  /** At least half of the letters are ones English is written with, plain or fancy. */
  function isLatin(text) {
    if (ASCII.test(text)) return true;
    let letters = 0, latin = 0;
    for (const c of text.match(/\p{Alphabetic}/gu) ?? []) {
      const code = c.codePointAt(0);
      letters += 1;
      if (code < 0x250 || (code >= 0x1d400 && code <= 0x1d7ff)) latin += 1;
    }
    return latin * 2 >= letters;
  }

  function isPlainlyForeign(prose, isShort) {
    const seen = new Set(), own = new Array(OTHERS.length).fill(0), shared = new Array(OTHERS.length).fill(0);
    let english = 0, accented = 0;
    for (const raw of prose.match(/[\p{L}\p{M}'’]+/gu) ?? []) {
      const word = fold(raw).replace(/['’]/g, "");
      // Each word counts once: "la la la la" isn't Spanish.
      if (!word || seen.has(word)) continue;
      seen.add(word);
      const isEnglish = ENGLISH.has(word), counts = isEnglish ? shared : own, languages = SMALL_WORDS.get(word) ?? 0;
      if (isEnglish) english += 1;
      else if (hasAccents(raw) || /[ıøæœßđł]/i.test(raw)) accented += 1;
      for (let i = 0; languages >> i; i++) if ((languages >> i) & 1) counts[i] += 1;
    }
    return own.some((count, i) => {
      const signs = count + Math.min(accented, 2), against = english - shared[i];
      if (isShort) return count >= 2 && against === 0 && (signs >= 3 || signs * 3 >= seen.size * 2);
      return count >= 1 && signs >= 2 && signs >= against * 2 && signs * 5 >= seen.size;
    });
  }

  /** Short captions and those made of tags say too little about their language, so they are read unless it is beyond doubt. */
  function isReadable(text) {
    const prose = text.split(/\p{White_Space}+/u)
      .filter(part => part && !/^[#@](?![\p{M}\u200d])/u.test(part) && !part.includes("://")).join(" ");
    let letters = 0;
    for (const c of characters(prose)) if (isLetter(c) && ++letters >= 20) break;
    const isShort = letters < 20;
    return isLatin(isShort ? text : prose) && !isPlainlyForeign(prose, isShort);
  }

  // MARK: Words

  const LOOKALIKES = { $: "s", 0: "o", 1: "i", 3: "e", "!": "i", "@": "a", 4: "a", 5: "s", 7: "t" };

  function wordsIn(text) {
    const chars = characters(text), result = [];
    const offsets = new Array(chars.length + 1);
    offsets[0] = 0;
    for (let i = 0; i < chars.length; i++) offsets[i + 1] = offsets[i] + chars[i].length;

    const isInnerApostrophe = i => (chars[i] === "'" || chars[i] === "’") && i > 0 && i + 1 < chars.length
      && isLetter(chars[i + 1]) && isLetter(chars[i - 1]);

    /** "f.u.c.k", "f-u-c-k" and "f u c k" are one word each. Single letters with spaces are common, so those need four. */
    function spelledOut(start) {
      const separator = chars[start + 1];
      if ((separator !== "." && separator !== "-" && separator !== " ") || !isLetter(chars[start])) return 0;
      let end = start + 1, count = 1;
      while (end + 1 < chars.length && chars[end] === separator && isLetter(chars[end + 1])) {
        const next = end + 2;
        if (next < chars.length && (isPartOfWord(chars[next]) || isInnerApostrophe(next))) break;
        end = next;
        count += 1;
      }
      return count >= (separator === " " ? 4 : 3) ? end : 0;
    }

    function add(start, end, isHashtag) {
      while (start < end && "!@*".includes(chars[start])) start += 1;
      while (start < end && "!@".includes(chars[end - 1])) end -= 1;
      if (start === end) return;
      const written = text.slice(offsets[start], offsets[end]), forms = formsOf(written, isHashtag);
      if (forms) result.push({ ...forms, isHashtag, start: offsets[start], end: offsets[end] });
    }

    /** "drunkTexts" and "drunk_texts" are two words each, and "IHateMondays" starts with "I". */
    function addParts(from, to, isHashtag) {
      const pieces = [];
      let start = from;
      for (let i = from; i < to; i++) {
        if (chars[i] === "_") {
          pieces.push([start, i]);
          start = i + 1;
        } else if (i + 1 < to && ((i === start && chars[i] === "I" && i + 2 < to && cases(chars[i + 1]) === "upper" && cases(chars[i + 2]) === "lower")
          || (cases(chars[i]) === "lower" && cases(chars[i + 1]) === "upper"))) {
          pieces.push([start, i + 1]);
          start = i + 1;
        }
      }
      pieces.push([start, to]);
      for (const [first, last] of pieces) add(first, last, isHashtag && pieces.length === 1);
    }

    let i = 0;
    while (i < chars.length) {
      if (chars[i].startsWith("🖕")) {
        result.push({ forms: ["🖕"], isMasked: false, hasAccents: false, isHashtag: false, start: offsets[i], end: offsets[i + 1] });
        i += 1;
        continue;
      }
      if (!isPartOfWord(chars[i])) { i += 1; continue; }
      const isHashtag = i > 0 && chars[i - 1] === "#";
      const spelled = spelledOut(i);
      if (spelled) {
        add(i, spelled, isHashtag);
        i = spelled;
        continue;
      }
      let end = i;
      while (end < chars.length && (isPartOfWord(chars[end]) || isInnerApostrophe(end))) end += 1;
      // A mention is someone's name, whatever it spells.
      if (chars[i] === "@" && i + 1 < end) {
        while (end < chars.length && (isPartOfWord(chars[end]) || chars[end] === ".")) end += 1;
      } else {
        addParts(i, end, isHashtag);
      }
      i = end;
    }
    return result;
  }

  /** Every spelling a word may stand for, such as "sh1t" and "shit". */
  function formsOf(written, isHashtag) {
    const plain = fold(written).replace(/['’.\- ]/g, "");
    const chars = characters(plain);
    const hasLetter = chars.some(isLetter);
    if (!hasLetter && !chars.some(isNumber)) return null;
    const forms = new Set([plain, trimmed(plain)]);
    if (hasLetter && /[$013!@457]/.test(plain)) forms.add(chars.map(c => LOOKALIKES[c] ?? c).join(""));
    // "f*u*c*k"
    if (chars.length >= 5 && chars[1] === "*" && chars.every((c, i) => (i % 2 ? c === "*" : isLetter(c)))) {
      forms.add(chars.filter((_, i) => i % 2 === 0).join(""));
    }
    // "fuuuuck" and "shiiit": nobody spells a word with three of the same letter.
    for (const form of [...forms]) {
      if (!/(.)\1\1/su.test(form) && ASCII.test(form)) continue;
      forms.add(squeezed(form, 1));
      forms.add(squeezed(form, 2));
    }
    if (isHashtag) for (const form of [...forms]) forms.add("#" + form);
    const list = [...forms];
    return { forms: list, isMasked: list.some(form => form.includes("*")), hasAccents: hasAccents(written) };
  }

  function trimmed(word) {
    let start = 0, end = word.length;
    while (start < end && (word[start] === "$" || word[start] === "*")) start += 1;
    while (start < end && (word[end - 1] === "$" || word[end - 1] === "*")) end -= 1;
    return word.slice(start, end);
  }

  function squeezed(word, count) {
    const chars = characters(word);
    let result = "";
    for (let start = 0, end; start < chars.length; start = end) {
      end = start + 1;
      while (end < chars.length && chars[end] === chars[start]) end += 1;
      result += chars[start].repeat(end - start >= 3 && isLetter(chars[start]) ? count : end - start);
    }
    return result;
  }

  // MARK: Matching

  /** "sh*t" stands for "shit": each star hides one letter. */
  function matchesMasked(expected, form) {
    if (!form.includes("*")) return false;
    const shown = characters(form), wanted = characters(expected);
    return shown.length >= 3 && shown.length === wanted.length && shown.some(isLetter)
      && shown.every((c, i) => c === wanted[i] || c === "*");
  }

  function matches(expected, word, topic) {
    if (topic === "slurs" && word.hasAccents) return false;
    if (word.forms.includes(expected)) return true;
    // "s***" is certainly a swear word, but which one is a guess, so it is never called more than that.
    return word.isMasked && word.forms.some(form =>
      matchesMasked(expected, form) && (topic === "language" || characters(form).filter(c => c !== "*").length > 1));
  }

  /** Where the phrase ends if it starts at this word, or -1 if it doesn't fit. */
  function endOf(phrase, words, index, place = 0) {
    if (place === phrase.places.length) return index;
    const { options, isOptional } = phrase.places[place];
    if (index < words.length && options.some(option => matches(option, words[index], phrase.topic))) {
      const end = endOf(phrase, words, index + 1, place + 1);
      if (end >= 0) return end;
    }
    return isOptional ? endOf(phrase, words, index, place + 1) : -1;
  }

  /**
   * "hate|despise my stupid? job": bars separate words that fit the same place, and a question mark ends a place that may be
   * left out. The first place never is. "#420" only fits a hashtag.
   */
  function phraseFrom(text, topic) {
    return {
      topic,
      places: text.split(" ").filter(Boolean).map(place => ({
        options: place.replace(/^\?+|\?+$/g, "").split("|").filter(Boolean).map(fold),
        isOptional: place.endsWith("?"),
      })),
    };
  }

  /** The phrase written as one word, which is how hashtags do it. Words that may be left out are. */
  function joined(phrase) {
    const needed = phrase.places.filter(place => !place.isOptional);
    if (needed.length < 2 || needed.reduce((count, place) => count * place.options.length, 1) > 400) return [];
    return needed.reduce((starts, place) => starts.flatMap(start => place.options.map(option => start + option)), [""])
      .filter(tag => characters(tag).length >= SHORTEST_TAG);
  }

  /** "Food porn" excuses "porn", but "woke up" doesn't excuse a longer phrase that happens to start with it. */
  function isExcused(span, phrase) {
    const overlaps = phrase.from < span.to && span.from < phrase.to;
    const isPartOfSpan = span.from <= phrase.from && phrase.to <= span.to && span.to - span.from > phrase.to - phrase.from;
    return overlaps && !isPartOfSpan;
  }

  function create(list) {
    const topicsIn = part => TOPICS.filter(topic => part[topic.id]).flatMap(topic => part[topic.id].map(text => [text, topic.id]));
    const phrases = [...topicsIn(list.topics), ...list.harmless.map(text => [text, HARMLESS])]
      .map(([text, topic]) => phraseFrom(text, topic)).filter(phrase => phrase.places.length);
    const inside = topicsIn(list.inside).map(([text, topic]) => ({ word: fold(text), topic }));

    /** Phrases by each word they can start with, and those words by length, for words with stars in them. */
    const byStart = new Map(), startsByLength = new Map();
    for (const phrase of phrases) {
      for (const word of phrase.places[0].options) {
        if (byStart.has(word)) { byStart.get(word).push(phrase); continue; }
        byStart.set(word, [phrase]);
        const length = characters(word).length;
        if (!startsByLength.has(length)) startsByLength.set(length, []);
        startsByLength.get(length).push(word);
      }
    }

    // A harmless phrase wins over one that isn't, as it does in a sentence.
    const hashtags = new Map();
    for (const phrase of phrases) {
      for (const tag of joined(phrase)) if (phrase.topic === HARMLESS || !hashtags.has(tag)) hashtags.set(tag, phrase.topic);
    }
    const longestTag = Math.max(0, ...Array.from(hashtags.keys(), tag => characters(tag).length));

    function candidates(word) {
      let starts = word.forms;
      if (word.isMasked) {
        // A star may hide a letter, but in "weed*" it hides nothing, so the word itself counts as well.
        const found = new Set(word.forms);
        for (const form of word.forms) {
          if (!form.includes("*")) continue;
          for (const start of startsByLength.get(characters(form).length) ?? []) if (matchesMasked(start, form)) found.add(start);
        }
        starts = [...found];
      }
      return starts.flatMap(start => byStart.get(start) ?? []);
    }

    /** What a hashtag is as a whole, and what it starts and ends with: "#ihatemyjob" ends with "hatemyjob". */
    function topicsOfTag(form) {
      const chars = characters(form), found = new Set([hashtags.get(form)]);
      for (let length = SHORTEST_TAG + 1; length < chars.length && length <= longestTag; length++) {
        found.add(hashtags.get(chars.slice(0, length).join("")));
        found.add(hashtags.get(chars.slice(-length).join("")));
      }
      found.delete(undefined);
      return found;
    }

    function hits(text, topics) {
      const wanted = new Set(topics), words = wordsIn(text), found = [], harmless = [];
      const add = (topic, from, to) => (topic === HARMLESS ? harmless : found).push({ topic, from, to });
      words.forEach((word, from) => {
        // The longest match per topic says the most.
        const ends = new Map();
        for (const phrase of candidates(word)) {
          const end = endOf(phrase, words, from);
          if (end >= 0) ends.set(phrase.topic, Math.max(end, ends.get(phrase.topic) ?? 0));
        }
        for (const [topic, end] of ends) add(topic, from, end);
        for (const form of word.forms) {
          for (const part of inside) if (form.includes(part.word)) add(part.topic, from, from + 1);
          if (word.isHashtag) for (const topic of topicsOfTag(form)) add(topic, from, from + 1);
        }
      });
      found.sort((a, b) => a.from - b.from || b.to - a.to || RANK.get(a.topic) - RANK.get(b.topic));
      const result = [], quoted = new Map();
      for (const span of found) {
        if (!wanted.has(span.topic) || harmless.some(phrase => isExcused(span, phrase))) continue;
        const start = words[span.from].start, end = words[span.to - 1].end;
        const quote = characters(text.slice(start, end)).map(c => (isSpace(c) ? " " : c)).join("").split(" ").filter(Boolean).join(" ");
        const key = quote.normalize().toLowerCase(), earlier = quoted.get(span.topic) ?? [];
        // Named once, but marked in the text wherever it comes back
        const same = earlier.find(other => other.key.includes(key));
        if (same) { if (start >= same.hit.end) (same.hit.again ??= []).push({ start, end }); continue; }
        const hit = { topic: span.topic, words: quote, start, end };
        quoted.set(span.topic, [...earlier, { key, hit }]);
        result.push(hit);
      }
      return result;
    }

    return {
      check: (text, topics = STANDARD) => (isReadable(text) ? { readable: true, hits: hits(text, topics) } : { readable: false }),
      /** The words alone, whatever the language. */
      hits: (text, topics = STANDARD) => hits(text, topics),
    };
  }

  globalThis.UncCheck = { TOPICS, STANDARD, create };
})();
