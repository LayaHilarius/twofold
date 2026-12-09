// Zusammen — German speaking course for two.
// Speaking only: no grammar lessons, no writing. Each phrase is "English|German".
// Dialogues: "A|English|German" — A and B swap roles on the second run.
// One unit ≈ one 60-minute session. A milestone check closes every stage.

export const STAGES = [
  { id: 1, title: 'First steps', de: 'Erste Schritte', goal: 'Greet, introduce yourselves, order, find your way' },
  { id: 2, title: 'Daily life', de: 'Alltag', goal: 'Talk about your day, family, likes, shopping, weather, health' },
  { id: 3, title: 'Plans & time', de: 'Pläne', goal: 'Make plans, tell what you did, travel, doctor and work talk' },
  { id: 4, title: 'Stories & opinions', de: 'Meinungen', goal: 'Give opinions, tell stories, compare, share feelings' },
  { id: 5, title: 'Natural conversation', de: 'Gespräche', goal: 'Small talk, reactions, polite requests, wishes, life in Germany' },
];

export const UNITS = [
  // ───────────── Stage 1 · Erste Schritte ─────────────
  { id: 1, stage: 1, title: 'Hello & goodbye', phrases: [
    'Hello!|Hallo!', 'Good morning!|Guten Morgen!', 'Good day! (formal hello)|Guten Tag!', 'Good evening!|Guten Abend!',
    'Good night!|Gute Nacht!', 'Bye!|Tschüss!', 'See you later!|Bis später!', 'See you tomorrow!|Bis morgen!',
    'How are you?|Wie geht’s?', 'I’m good, thanks.|Mir geht’s gut, danke.', 'And you?|Und dir?', 'Not so good.|Nicht so gut.',
    'Great!|Super!', 'Nice to see you!|Schön, dich zu sehen!',
  ], dialogue: [
    'A|Good morning!|Guten Morgen!', 'B|Good morning! How are you?|Guten Morgen! Wie geht’s?', 'A|I’m good, thanks. And you?|Mir geht’s gut, danke. Und dir?',
    'B|Great! Nice to see you!|Super! Schön, dich zu sehen!', 'A|See you later!|Bis später!', 'B|Bye!|Tschüss!',
  ], talk: { topic: 'Greet each other 5 times', prompts: ['Morning, evening, night: use the right greeting', 'Ask “Wie geht’s?” and answer differently each time', 'Say goodbye three different ways'] } },

  { id: 2, stage: 1, title: 'Me & you', phrases: [
    'My name is Laya.|Ich heiße Laya.', 'What’s your name?|Wie heißt du?', 'I come from India.|Ich komme aus Indien.', 'Where are you from?|Woher kommst du?',
    'I live in Bengaluru.|Ich wohne in Bengaluru.', 'Where do you live?|Wo wohnst du?', 'I am an engineer. (Laya)|Ich bin Ingenieurin.', 'I’m becoming a doctor. (Abhi)|Ich werde Arzt.',
    'What do you do for work?|Was machst du beruflich?', 'I am 22 years old.|Ich bin 22 Jahre alt.', 'Nice to meet you!|Freut mich!',
    'This is my boyfriend Abhi.|Das ist mein Freund Abhi.', 'This is my girlfriend Laya.|Das ist meine Freundin Laya.', 'How old are you?|Wie alt bist du?',
  ], dialogue: [
    'A|Hello! What’s your name?|Hallo! Wie heißt du?', 'B|My name is Abhi. And you?|Ich heiße Abhi. Und du?', 'A|My name is Laya. Where are you from?|Ich heiße Laya. Woher kommst du?',
    'B|I come from India. I live in Karaikal.|Ich komme aus Indien. Ich wohne in Karaikal.', 'A|What do you do for work?|Was machst du beruflich?', 'B|I’m becoming a doctor. Nice to meet you!|Ich werde Arzt. Freut mich!',
  ], talk: { topic: 'Pretend you just met at a party', prompts: ['Name, city, country', 'Work or studies', 'Introduce a friend or family member'] } },

  { id: 3, stage: 1, title: 'Please, sorry & help', phrases: [
    'Yes.|Ja.', 'No.|Nein.', 'Please. / You’re welcome.|Bitte.', 'Thank you very much!|Danke schön!',
    'My pleasure.|Gern geschehen.', 'Excuse me!|Entschuldigung!', 'I’m sorry.|Es tut mir leid.', 'No problem.|Kein Problem.',
    'I don’t understand.|Ich verstehe nicht.', 'Can you repeat that?|Kannst du das wiederholen?', 'Slower, please.|Langsamer, bitte.',
    'What does that mean?|Was bedeutet das?', 'How do you say … in German?|Wie sagt man … auf Deutsch?', 'I speak a little German.|Ich spreche ein bisschen Deutsch.',
  ], dialogue: [
    'A|Excuse me! Do you speak English?|Entschuldigung! Sprechen Sie Englisch?', 'B|A little. How can I help?|Ein bisschen. Wie kann ich helfen?', 'A|I speak a little German. Slower, please.|Ich spreche ein bisschen Deutsch. Langsamer, bitte.',
    'B|No problem!|Kein Problem!', 'A|Thank you very much!|Danke schön!', 'B|My pleasure.|Gern geschehen.',
  ], talk: { topic: 'Rescue each other', prompts: ['One speaks fast German-ish, the other asks to repeat / slow down', 'Ask what words mean', 'Apologise for something silly'] } },

  { id: 4, stage: 1, title: 'Numbers, time & money', phrases: [
    'One, two, three, four, five|Eins, zwei, drei, vier, fünf', 'Six, seven, eight, nine, ten|Sechs, sieben, acht, neun, zehn', 'What time is it?|Wie spät ist es?',
    'It’s eight o’clock.|Es ist acht Uhr.', 'At what time?|Um wie viel Uhr?', 'Today|Heute', 'Tomorrow|Morgen', 'Yesterday|Gestern', 'Now|Jetzt',
    'How much does that cost?|Wie viel kostet das?', 'That costs ten euros.|Das kostet zehn Euro.', 'Too expensive!|Zu teuer!',
    'I don’t have time.|Ich habe keine Zeit.', 'Do you have time?|Hast du Zeit?',
  ], dialogue: [
    'A|What time is it?|Wie spät ist es?', 'B|It’s eight o’clock.|Es ist acht Uhr.', 'A|Do you have time now?|Hast du jetzt Zeit?',
    'B|No, I don’t have time. Tomorrow?|Nein, ich habe keine Zeit. Morgen?', 'A|How much does that cost?|Wie viel kostet das?', 'B|Ten euros. Too expensive!|Zehn Euro. Zu teuer!',
  ], talk: { topic: 'Market game', prompts: ['One “sells” things in the room, the other asks prices', 'Count to 10 together, then backwards', 'Ask and tell the time 5 times'] } },

  { id: 5, stage: 1, title: 'Food & café', phrases: [
    'I’m hungry.|Ich habe Hunger.', 'I’m thirsty.|Ich habe Durst.', 'A coffee, please.|Einen Kaffee, bitte.', 'I’d like water.|Ich möchte Wasser.',
    'What would you like to eat?|Was möchtest du essen?', 'I’m vegetarian. (f)|Ich bin Vegetarierin.', 'That tastes good!|Das schmeckt gut!', 'Delicious!|Lecker!',
    'The bill, please.|Die Rechnung, bitte.', 'Another tea, please.|Noch einen Tee, bitte.', 'Without sugar, please.|Ohne Zucker, bitte.',
    'Enjoy your meal!|Guten Appetit!', 'Cheers!|Prost!', 'Can we pay separately?|Können wir getrennt zahlen?',
  ], dialogue: [
    'A|Hello! What would you like?|Hallo! Was möchten Sie?', 'B|A coffee, please. Without sugar.|Einen Kaffee, bitte. Ohne Zucker.', 'A|And to eat?|Und zu essen?',
    'B|I’m hungry! A pizza, please.|Ich habe Hunger! Eine Pizza, bitte.', 'A|Enjoy your meal!|Guten Appetit!', 'B|Delicious! The bill, please.|Lecker! Die Rechnung, bitte.',
  ], talk: { topic: 'Café role-play', prompts: ['Waiter and guest, then swap', 'Order a drink and food for each other', 'Complain politely: too sweet, too cold'] } },

  { id: 6, stage: 1, title: 'Finding your way', phrases: [
    'Where is the train station?|Wo ist der Bahnhof?', 'Where is the toilet?|Wo ist die Toilette?', 'Straight ahead.|Geradeaus.', 'Left.|Links.', 'Right.|Rechts.',
    'Is it far?|Ist es weit?', 'It’s nearby.|Es ist in der Nähe.', 'I’m looking for the hotel.|Ich suche das Hotel.', 'A ticket to Berlin, please.|Eine Fahrkarte nach Berlin, bitte.',
    'When does the train leave?|Wann fährt der Zug?', 'I’m lost.|Ich habe mich verlaufen.', 'Can you help me?|Können Sie mir helfen?', 'Here.|Hier.', 'Over there.|Dort.',
  ], dialogue: [
    'A|Excuse me, I’m lost. Can you help me?|Entschuldigung, ich habe mich verlaufen. Können Sie mir helfen?', 'B|Of course. What are you looking for?|Natürlich. Was suchen Sie?',
    'A|I’m looking for the train station. Is it far?|Ich suche den Bahnhof. Ist es weit?', 'B|No, it’s nearby. Straight ahead, then left.|Nein, es ist in der Nähe. Geradeaus, dann links.',
    'A|Thank you very much!|Danke schön!', 'B|You’re welcome. Have a good trip!|Bitte. Gute Reise!',
  ], talk: { topic: 'Guide each other around your home', prompts: ['Give directions to the kitchen, the door, the window', 'Buy a train ticket', 'Ask where things are'] } },

  // ───────────── Stage 2 · Alltag ─────────────
  { id: 7, stage: 2, title: 'My day', phrases: [
    'I get up at seven.|Ich stehe um sieben Uhr auf.', 'I drink coffee.|Ich trinke Kaffee.', 'I go to work.|Ich gehe zur Arbeit.', 'I work from home.|Ich arbeite von zu Hause.',
    'I’m learning German.|Ich lerne Deutsch.', 'I cook dinner.|Ich koche Abendessen.', 'I go to bed.|Ich gehe ins Bett.', 'I’m tired.|Ich bin müde.',
    'What are you doing today?|Was machst du heute?', 'Today I’m working.|Heute arbeite ich.', 'I’m free at the weekend.|Am Wochenende habe ich frei.',
    'I have a lot to do.|Ich habe viel zu tun.', 'I study at the hospital. (Abhi)|Ich lerne im Krankenhaus.',
  ], dialogue: [
    'A|What are you doing today?|Was machst du heute?', 'B|I have a lot to do. I study until six.|Ich habe viel zu tun. Ich lerne bis sechs.', 'A|And then?|Und dann?',
    'B|Then I cook dinner and go to bed.|Dann koche ich Abendessen und gehe ins Bett.', 'A|I’m tired too. I get up at seven.|Ich bin auch müde. Ich stehe um sieben Uhr auf.', 'B|Good night!|Gute Nacht!',
  ], talk: { topic: 'Describe your whole day', prompts: ['Morning to night, in order', 'What’s different at the weekend?', 'Ask each other 3 questions'] } },

  { id: 8, stage: 2, title: 'Family & love', phrases: [
    'My family|Meine Familie', 'My mother|Meine Mutter', 'My father|Mein Vater', 'My brother|Mein Bruder', 'My sister|Meine Schwester',
    'Do you have siblings?|Hast du Geschwister?', 'I have one brother.|Ich habe einen Bruder.', 'My parents live in Kerala.|Meine Eltern wohnen in Kerala.',
    'He is very nice.|Er ist sehr nett.', 'She is funny.|Sie ist lustig.', 'We’ve been together for a year.|Wir sind seit einem Jahr zusammen.',
    'I love you.|Ich liebe dich.', 'I miss you.|Ich vermisse dich.',
  ], dialogue: [
    'A|Do you have siblings?|Hast du Geschwister?', 'B|Yes, I have one sister. She is funny.|Ja, ich habe eine Schwester. Sie ist lustig.', 'A|Where do your parents live?|Wo wohnen deine Eltern?',
    'B|My parents live in Karaikal.|Meine Eltern wohnen in Karaikal.', 'A|I miss you.|Ich vermisse dich.', 'B|I love you.|Ich liebe dich.',
  ], talk: { topic: 'Show your family (photos help!)', prompts: ['Who is who?', 'One nice thing about each person', 'How long have you been together?'] } },

  { id: 9, stage: 2, title: 'Likes & dislikes', phrases: [
    'I like that.|Das mag ich.', 'I don’t like that.|Das mag ich nicht.', 'What do you like?|Was magst du?', 'I like eating pizza.|Ich esse gern Pizza.',
    'I like listening to music.|Ich höre gern Musik.', 'I like reading.|Ich lese gern.', 'My favourite food is dosa.|Mein Lieblingsessen ist Dosa.', 'I like it. (it pleases me)|Das gefällt mir.',
    'I think that’s great.|Das finde ich toll.', 'That’s boring.|Das ist langweilig.', 'I don’t feel like it.|Ich habe keine Lust.',
    'Tea or coffee?|Lieber Tee oder Kaffee?', 'I prefer tea.|Lieber Tee.',
  ], dialogue: [
    'A|What do you like?|Was magst du?', 'B|I like listening to music. And you?|Ich höre gern Musik. Und du?', 'A|I like reading. Tea or coffee?|Ich lese gern. Lieber Tee oder Kaffee?',
    'B|Coffee! My favourite food is biryani.|Kaffee! Mein Lieblingsessen ist Biryani.', 'A|I think that’s great!|Das finde ich toll!', 'B|And football? – Boring!|Und Fußball? – Langweilig!',
  ], talk: { topic: 'This or that?', prompts: ['Ask 10 “lieber … oder …?” questions', 'Your favourite food, film, song', 'Something you really don’t like'] } },

  { id: 10, stage: 2, title: 'Shopping & clothes', phrases: [
    'I need a jacket.|Ich brauche eine Jacke.', 'Do you have this in size M?|Haben Sie das in Größe M?', 'Can I try this on?|Kann ich das anprobieren?',
    'That fits well.|Das passt gut.', 'That’s too big.|Das ist zu groß.', 'Too small.|Zu klein.', 'I’ll take it.|Ich nehme das.', 'Can I pay by card?|Kann ich mit Karte zahlen?',
    'Cash or card?|Bar oder mit Karte?', 'Where is the checkout?|Wo ist die Kasse?', 'Just looking, thanks.|Ich schaue nur, danke.', 'Is there this in blue?|Gibt es das in Blau?',
  ], dialogue: [
    'A|Hello, can I help you?|Hallo, kann ich Ihnen helfen?', 'B|I need a jacket. Do you have this in size M?|Ich brauche eine Jacke. Haben Sie das in Größe M?',
    'A|Yes, here. Would you like to try it on?|Ja, hier. Möchten Sie sie anprobieren?', 'B|It fits well! Is there this in blue?|Sie passt gut! Gibt es die in Blau?',
    'A|Yes. Cash or card?|Ja. Bar oder mit Karte?', 'B|By card. I’ll take it.|Mit Karte. Ich nehme sie.',
  ], talk: { topic: 'Pack for Manali in German', prompts: ['Name clothes you need for snow', 'Too big / too small: describe your clothes', 'Shop for each other'] } },

  { id: 11, stage: 2, title: 'Weather & seasons', phrases: [
    'What’s the weather like?|Wie ist das Wetter?', 'It’s cold.|Es ist kalt.', 'It’s hot.|Es ist heiß.', 'It’s raining.|Es regnet.', 'It’s snowing.|Es schneit.',
    'The sun is shining.|Die Sonne scheint.', 'It’s windy.|Es ist windig.', 'I’m cold.|Mir ist kalt.', 'Put on a jacket!|Zieh eine Jacke an!',
    'In winter|Im Winter', 'In summer|Im Sommer', 'I love snow!|Ich liebe Schnee!', 'Tomorrow it’ll be warm.|Morgen wird es warm.',
  ], dialogue: [
    'A|What’s the weather like in Manali?|Wie ist das Wetter in Manali?', 'B|It’s snowing! It’s very cold.|Es schneit! Es ist sehr kalt.', 'A|I’m cold already!|Mir ist schon kalt!',
    'B|Put on a jacket!|Zieh eine Jacke an!', 'A|And tomorrow?|Und morgen?', 'B|Tomorrow the sun is shining. I love snow!|Morgen scheint die Sonne. Ich liebe Schnee!',
  ], talk: { topic: 'Weather report', prompts: ['Today’s weather where each of you is', 'Your favourite season and why', 'What to wear tomorrow'] } },

  { id: 12, stage: 2, title: 'Health & feelings', phrases: [
    'I don’t feel well.|Mir geht es nicht gut.', 'I have a headache.|Ich habe Kopfschmerzen.', 'I’m sick.|Ich bin krank.', 'I need a doctor.|Ich brauche einen Arzt.',
    'Where is the pharmacy?|Wo ist die Apotheke?', 'Did you take your tablets?|Hast du deine Tabletten genommen?', 'Get well soon!|Gute Besserung!', 'I’m happy.|Ich bin glücklich.',
    'I’m sad.|Ich bin traurig.', 'I’m stressed.|Ich bin gestresst.', 'Don’t worry.|Keine Sorge.', 'Everything will be fine.|Alles wird gut.', 'Take care of yourself!|Pass auf dich auf!',
  ], dialogue: [
    'A|How are you?|Wie geht’s dir?', 'B|I don’t feel well. I have a headache.|Mir geht es nicht gut. Ich habe Kopfschmerzen.', 'A|Did you take your tablets?|Hast du deine Tabletten genommen?',
    'B|Yes. I’m stressed.|Ja. Ich bin gestresst.', 'A|Don’t worry. Everything will be fine.|Keine Sorge. Alles wird gut.', 'B|Thanks. Take care of yourself!|Danke. Pass auf dich auf!',
  ], talk: { topic: 'Daily check-in, in German', prompts: ['How do you feel today, and why?', 'Remind each other of medicines', 'Cheer each other up'] } },

  // ───────────── Stage 3 · Pläne ─────────────
  { id: 13, stage: 3, title: 'Making plans', phrases: [
    'Are you free tonight?|Hast du heute Abend Zeit?', 'Shall we go to the cinema?|Wollen wir ins Kino gehen?', 'Good idea!|Gute Idee!', 'Unfortunately I can’t.|Leider kann ich nicht.',
    'Maybe tomorrow?|Vielleicht morgen?', 'When shall we meet?|Wann treffen wir uns?', 'At six?|Um sechs?', 'Where shall we meet?|Wo treffen wir uns?',
    'I’ll pick you up.|Ich hole dich ab.', 'I’m looking forward to it!|Ich freue mich!', 'I’m running late.|Ich komme zu spät.', 'I’m almost there.|Ich bin gleich da.', 'See you soon!|Bis gleich!',
  ], dialogue: [
    'A|Are you free tonight?|Hast du heute Abend Zeit?', 'B|Yes! Shall we go to the cinema?|Ja! Wollen wir ins Kino gehen?', 'A|Good idea! When shall we meet?|Gute Idee! Wann treffen wir uns?',
    'B|At six? I’ll pick you up.|Um sechs? Ich hole dich ab.', 'A|I’m looking forward to it!|Ich freue mich!', 'B|See you soon!|Bis gleich!',
  ], talk: { topic: 'Plan your next meet-up', prompts: ['When, where, what to do', 'Suggest, refuse, suggest again', 'One of you is running late'] } },

  { id: 14, stage: 3, title: 'What I did', phrases: [
    'What did you do at the weekend?|Was hast du am Wochenende gemacht?', 'I slept a lot.|Ich habe viel geschlafen.', 'I met friends.|Ich habe Freunde getroffen.',
    'We ate together.|Wir haben zusammen gegessen.', 'I went home.|Ich bin nach Hause gefahren.', 'I watched a film.|Ich habe einen Film gesehen.',
    'It was nice.|Es war schön.', 'It was exhausting.|Es war anstrengend.', 'I studied.|Ich habe gelernt.', 'I was at the hospital.|Ich war im Krankenhaus.',
    'How was your day?|Wie war dein Tag?', 'My day was long.|Mein Tag war lang.', 'I worked a lot.|Ich habe viel gearbeitet.',
  ], dialogue: [
    'A|How was your day?|Wie war dein Tag?', 'B|My day was long. I was at the hospital.|Mein Tag war lang. Ich war im Krankenhaus.', 'A|And what did you do in the evening?|Und was hast du am Abend gemacht?',
    'B|I studied and watched a film.|Ich habe gelernt und einen Film gesehen.', 'A|I worked a lot. It was exhausting.|Ich habe viel gearbeitet. Es war anstrengend.', 'B|Poor you! Sleep well.|Du Arme! Schlaf gut.',
  ], talk: { topic: 'Yesterday, in detail', prompts: ['Tell your whole yesterday', 'Last weekend: 5 things you did', 'Ask “und dann?” to keep the story going'] } },

  { id: 15, stage: 3, title: 'Future & dreams', phrases: [
    'Next year|Nächstes Jahr', 'I want to move to Germany.|Ich möchte nach Deutschland ziehen.', 'I want to become a doctor. (Abhi)|Ich will Arzt werden.',
    'I want to become an engineer. (Laya)|Ich will Ingenieurin werden.', 'My dream is …|Mein Traum ist …', 'We want to travel together.|Wir wollen zusammen reisen.',
    'I hope that …|Ich hoffe, dass …', 'Someday|Irgendwann', 'Soon|Bald', 'What are your plans?|Was sind deine Pläne?', 'I’m taking an exam.|Ich mache eine Prüfung.',
    'Keep your fingers crossed for me!|Drück mir die Daumen!', 'I’m sure you’ll make it.|Ich bin sicher, du schaffst das.',
  ], dialogue: [
    'A|What are your plans for next year?|Was sind deine Pläne für nächstes Jahr?', 'B|I’m taking an exam. I want to become a doctor.|Ich mache eine Prüfung. Ich will Arzt werden.',
    'A|Keep your fingers crossed for me too!|Drück mir auch die Daumen!', 'B|Why?|Warum?', 'A|I want to move to Germany someday.|Ich möchte irgendwann nach Deutschland ziehen.',
    'B|We want to travel together!|Wir wollen zusammen reisen!',
  ], talk: { topic: 'Our 2027', prompts: ['Each of your goals for next year', 'One dream trip together', 'What you hope for each other'] } },

  { id: 16, stage: 3, title: 'Travel & hotels', phrases: [
    'I booked a room.|Ich habe ein Zimmer reserviert.', 'For two nights.|Für zwei Nächte.', 'Is breakfast included?|Ist das Frühstück inklusive?',
    'When is check-out?|Wann ist der Check-out?', 'We’d like to do a day trip.|Wir möchten einen Ausflug machen.', 'What can you do here?|Was kann man hier machen?',
    'Can you take a photo of us?|Können Sie ein Foto von uns machen?', 'The view is beautiful!|Die Aussicht ist wunderschön!', 'We are tourists.|Wir sind Touristen.',
    'The flight is delayed.|Der Flug hat Verspätung.', 'Where is the exit?|Wo ist der Ausgang?', 'Have a good trip!|Gute Reise!',
  ], dialogue: [
    'A|Good evening! I booked a room. For two nights.|Guten Abend! Ich habe ein Zimmer reserviert. Für zwei Nächte.', 'B|Welcome! Your name, please?|Willkommen! Ihr Name, bitte?',
    'A|Laya. Is breakfast included?|Laya. Ist das Frühstück inklusive?', 'B|Yes, from seven to ten.|Ja, von sieben bis zehn.',
    'A|What can you do here?|Was kann man hier machen?', 'B|A day trip to the mountains. The view is beautiful!|Einen Ausflug in die Berge. Die Aussicht ist wunderschön!',
  ], talk: { topic: 'Check in to your Manali hotel', prompts: ['Receptionist and guest, then swap', 'Ask about breakfast, check-out, activities', 'Ask a stranger for a couple photo'] } },

  { id: 17, stage: 3, title: 'At the doctor', phrases: [
    'What’s wrong? (formal)|Was fehlt Ihnen?', 'Since when have you had pain?|Seit wann haben Sie Schmerzen?', 'For three days.|Seit drei Tagen.', 'Where does it hurt?|Wo tut es weh?',
    'It hurts here.|Hier tut es weh.', 'Do you have a fever?|Haben Sie Fieber?', 'I’ll prescribe you a medicine.|Ich verschreibe Ihnen ein Medikament.',
    'Take this twice a day.|Nehmen Sie das zweimal am Tag.', 'Are you allergic?|Sind Sie allergisch?', 'Breathe in deeply.|Atmen Sie tief ein.',
    'Open your mouth.|Machen Sie den Mund auf.', 'You need to rest.|Sie müssen sich ausruhen.',
  ], dialogue: [
    'A|Good morning. What’s wrong?|Guten Morgen. Was fehlt Ihnen?', 'B|I have a sore throat.|Ich habe Halsschmerzen.', 'A|Since when?|Seit wann?',
    'B|For three days. And I have a fever.|Seit drei Tagen. Und ich habe Fieber.', 'A|Open your mouth. Are you allergic?|Machen Sie den Mund auf. Sind Sie allergisch?',
    'B|No.|Nein.',
  ], talk: { topic: 'Dr. Abhi’s clinic', prompts: ['Abhi is the doctor, Laya the patient, then swap', 'Three different problems', 'Give instructions for medicine'] } },

  { id: 18, stage: 3, title: 'At work', phrases: [
    'I work as an engineer. (Laya)|Ich arbeite als Ingenieurin.', 'I have a meeting.|Ich habe ein Meeting.', 'I write code.|Ich schreibe Code.', 'The customer has a problem.|Der Kunde hat ein Problem.',
    'I can solve that.|Ich kann das lösen.', 'Let’s discuss that.|Lass uns das besprechen.', 'Do you have a minute?|Hast du kurz Zeit?', 'I’ll send you an email.|Ich schicke dir eine E-Mail.',
    'That’s urgent.|Das ist dringend.', 'By when do you need that?|Bis wann brauchst du das?', 'Good work!|Gute Arbeit!', 'Done for the day!|Feierabend!',
  ], dialogue: [
    'A|Do you have a minute?|Hast du kurz Zeit?', 'B|Yes, what’s up?|Ja, was gibt’s?', 'A|The customer has a problem. It’s urgent.|Der Kunde hat ein Problem. Es ist dringend.',
    'B|By when do you need that?|Bis wann brauchst du das?', 'A|Today. Can you solve it?|Heute. Kannst du das lösen?', 'B|Yes! I’ll send you an email.|Ja! Ich schicke dir eine E-Mail.',
  ], talk: { topic: 'Your workday', prompts: ['Laya: explain what an FDE does, simply', 'Abhi: explain a day in the hospital', 'Ask each other for help with something'] } },

  // ───────────── Stage 4 · Meinungen ─────────────
  { id: 19, stage: 4, title: 'Opinions', phrases: [
    'I think that …|Ich denke, dass …', 'In my opinion …|Meiner Meinung nach …', 'I think you’re right.|Ich finde, du hast recht.', 'I see it differently.|Da bin ich anderer Meinung.',
    'That’s true.|Das stimmt.', 'That’s not true.|Das stimmt nicht.', 'It depends.|Kommt darauf an.', 'What do you think?|Was denkst du?',
    'I’m not sure.|Ich bin mir nicht sicher.', 'Exactly!|Genau!', 'Definitely.|Auf jeden Fall.', 'No way!|Auf keinen Fall!',
  ], dialogue: [
    'A|What do you think: mountains or beach?|Was denkst du: Berge oder Strand?', 'B|In my opinion, mountains!|Meiner Meinung nach Berge!', 'A|I see it differently. Beach!|Da bin ich anderer Meinung. Strand!',
    'B|It depends. In winter, mountains.|Kommt darauf an. Im Winter Berge.', 'A|That’s true.|Das stimmt.', 'B|Exactly!|Genau!',
  ], talk: { topic: 'Friendly debate', prompts: ['Cats or dogs?', 'City or village?', 'Morning person or night owl? Defend your side for 1 minute'] } },

  { id: 20, stage: 4, title: 'Telling a story', phrases: [
    'Something funny happened yesterday.|Gestern ist etwas Lustiges passiert.', 'Imagine …|Stell dir vor …', 'First …|Zuerst …', 'Then …|Dann …', 'After that …|Danach …',
    'Suddenly …|Plötzlich …', 'In the end …|Am Ende …', 'And then?|Und dann?', 'Really?|Echt?', 'I don’t believe it!|Das glaube ich nicht!',
    'I had to laugh.|Ich musste lachen.', 'What a story!|Was für eine Geschichte!',
  ], dialogue: [
    'A|Imagine, something funny happened yesterday.|Stell dir vor, gestern ist etwas Lustiges passiert.', 'B|Really? Tell me!|Echt? Erzähl!', 'A|First I lost my phone.|Zuerst habe ich mein Handy verloren.',
    'B|And then?|Und dann?', 'A|Suddenly it was in my bag!|Plötzlich war es in meiner Tasche!', 'B|I had to laugh!|Ich musste lachen!',
  ], talk: { topic: 'Story time', prompts: ['Tell how you two met', 'A funny moment from your last trip', 'The listener must react 5 times'] } },

  { id: 21, stage: 4, title: 'Comparing', phrases: [
    'better|besser', 'worse|schlechter', 'That’s better than …|Das ist besser als …', 'I like … best.|Am liebsten mag ich …', 'more|mehr', 'less|weniger',
    'just as good|genauso gut', 'bigger / smaller|größer / kleiner', 'I prefer tea to coffee.|Ich trinke lieber Tee als Kaffee.', 'Berlin is bigger than Munich.|Berlin ist größer als München.',
    'That’s the most beautiful photo.|Das ist das schönste Foto.', 'the best …|der beste …',
  ], dialogue: [
    'A|Which is better, Manali or Goa?|Was ist besser, Manali oder Goa?', 'B|Manali is colder than Goa.|Manali ist kälter als Goa.', 'A|But Goa is more fun!|Aber Goa macht mehr Spaß!',
    'B|I like the mountains best.|Am liebsten mag ich die Berge.', 'A|This is the most beautiful photo!|Das ist das schönste Foto!', 'B|Just as good as the last one.|Genauso gut wie das letzte.',
  ], talk: { topic: 'Rank things', prompts: ['Your 3 best trips, compared', 'Compare Bengaluru and Karaikal', 'Best and worst food you’ve eaten'] } },

  { id: 22, stage: 4, title: 'Deeper feelings', phrases: [
    'I’m proud of you.|Ich bin stolz auf dich.', 'You make me happy.|Du machst mich glücklich.', 'I’m nervous.|Ich bin nervös.', 'I’m afraid of …|Ich habe Angst vor …',
    'I’m disappointed.|Ich bin enttäuscht.', 'I’m grateful.|Ich bin dankbar.', 'I’m sorry that …|Es tut mir leid, dass …', 'I understand you.|Ich verstehe dich.',
    'How do you feel?|Wie fühlst du dich?', 'You can do it!|Du schaffst das!', 'I’m there for you.|Ich bin für dich da.', 'You’re important to me.|Du bist mir wichtig.',
  ], dialogue: [
    'A|How do you feel?|Wie fühlst du dich?', 'B|I’m nervous. The exam is soon.|Ich bin nervös. Die Prüfung ist bald.', 'A|You can do it! I’m proud of you.|Du schaffst das! Ich bin stolz auf dich.',
    'B|Thank you. You make me happy.|Danke. Du machst mich glücklich.', 'A|I’m there for you.|Ich bin für dich da.', 'B|You’re important to me.|Du bist mir wichtig.',
  ], talk: { topic: 'Feelings check', prompts: ['Something you’re nervous about', 'Something you’re grateful for this week', 'Say 3 things you’re proud of in each other'] } },

  { id: 23, stage: 4, title: 'Home & chores', phrases: [
    'Can you take out the trash?|Kannst du den Müll rausbringen?', 'I’m tidying up.|Ich räume auf.', 'I’m doing laundry.|Ich wasche Wäsche.', 'We need to go shopping.|Wir müssen einkaufen.',
    'The fridge is empty.|Der Kühlschrank ist leer.', 'Who’s cooking today?|Wer kocht heute?', 'I’ll do the dishes.|Ich mache den Abwasch.', 'The room is messy.|Das Zimmer ist unordentlich.',
    'Help me, please!|Hilf mir bitte!', 'Thanks for helping.|Danke, dass du geholfen hast.', 'The rent|Die Miete', 'The neighbours are loud.|Die Nachbarn sind laut.',
  ], dialogue: [
    'A|Can you take out the trash?|Kannst du den Müll rausbringen?', 'B|Yes, later. Who’s cooking today?|Ja, später. Wer kocht heute?', 'A|You! The fridge is empty.|Du! Der Kühlschrank ist leer.',
    'B|Then we need to go shopping.|Dann müssen wir einkaufen.', 'A|I’ll do the dishes.|Ich mache den Abwasch.', 'B|Thanks for helping!|Danke, dass du hilfst!',
  ], talk: { topic: 'Our future home', prompts: ['Split the chores fairly', 'Describe your dream flat', 'Complain about a messy room, nicely'] } },

  { id: 24, stage: 4, title: 'Problems & solutions', phrases: [
    'I have a problem.|Ich habe ein Problem.', 'What’s wrong?|Was ist los?', 'That doesn’t work.|Das funktioniert nicht.', 'I lost my key.|Ich habe meinen Schlüssel verloren.',
    'What should we do?|Was sollen wir machen?', 'We could …|Wir könnten …', 'That’s a good solution.|Das ist eine gute Lösung.', 'No idea.|Keine Ahnung.',
    'Let’s try …|Lass uns … versuchen.', 'It worked!|Es hat geklappt!', 'What a pity!|Schade!', 'Not a big deal.|Nicht schlimm.',
  ], dialogue: [
    'A|What’s wrong?|Was ist los?', 'B|I lost my key!|Ich habe meinen Schlüssel verloren!', 'A|What should we do?|Was sollen wir machen?',
    'B|We could call the landlord.|Wir könnten den Vermieter anrufen.', 'A|Good idea. – It worked!|Gute Idee. – Es hat geklappt!', 'B|Not a big deal!|Nicht schlimm!',
  ], talk: { topic: 'Fix it together', prompts: ['The train is cancelled: what now?', 'The hotel lost your booking', 'Your phone is dead in Berlin'] } },

  // ───────────── Stage 5 · Gespräche ─────────────
  { id: 25, stage: 5, title: 'Small talk', phrases: [
    'What’s new?|Was gibt’s Neues?', 'Long time no see!|Lange nicht gesehen!', 'How’s it going?|Wie läuft’s?', 'It’s going well!|Läuft!', 'Well …|Na ja …',
    'Oh, I see!|Ach so!', 'To be honest …|Ehrlich gesagt …', 'By the way …|Übrigens …', 'You know what?|Weißt du was?', 'Pardon?|Wie bitte?',
    'Never mind.|Macht nichts.', 'Of course!|Na klar!',
  ], dialogue: [
    'A|Long time no see! What’s new?|Lange nicht gesehen! Was gibt’s Neues?', 'B|Well … to be honest, a lot of stress.|Na ja … ehrlich gesagt, viel Stress.',
    'A|Oh, I see! And otherwise?|Ach so! Und sonst?', 'B|It’s going well! By the way, I’m learning German.|Läuft! Übrigens lerne ich Deutsch.',
    'A|You know what? Me too!|Weißt du was? Ich auch!', 'B|Of course you do!|Na klar!',
  ], talk: { topic: 'Run into each other in Berlin', prompts: ['3 minutes of small talk, no English', 'Use “übrigens” and “ehrlich gesagt”', 'End the chat politely'] } },

  { id: 26, stage: 5, title: 'Reactions', phrases: [
    'So … / Well …|Also …', 'Actually …|Eigentlich …', 'Seriously?|Echt jetzt?', 'Wow! / Crazy!|Krass!', 'Amazing!|Wahnsinn!', 'Oh no!|Oh nein!',
    'Luckily!|Zum Glück!', 'So what?|Na und?', 'Whatever. / Doesn’t matter.|Egal.', 'Right?|Stimmt’s?', 'Come on!|Ach komm!', 'That’s so sweet!|Wie süß!',
  ], dialogue: [
    'A|So … I passed the test!|Also … ich habe den Test bestanden!', 'B|Seriously? Amazing!|Echt jetzt? Wahnsinn!', 'A|Actually, only just.|Eigentlich nur knapp.',
    'B|So what? Passed is passed!|Na und? Bestanden ist bestanden!', 'A|Luckily!|Zum Glück!', 'B|Come on, we’re celebrating!|Ach komm, wir feiern!',
  ], talk: { topic: 'React!', prompts: ['One tells news, the other reacts with a different word each time', 'Good news / bad news game', 'No “ok” allowed!'] } },

  { id: 27, stage: 5, title: 'Polite requests', phrases: [
    'Could you help me?|Könntest du mir helfen?', 'Would you …?|Würdest du …?', 'Would you have a moment?|Hättest du kurz Zeit?', 'Would that be possible?|Wäre das möglich?',
    'I’d like … (polite)|Ich hätte gern …', 'May I …?|Darf ich …?', 'Do you mind if …?|Macht es dir etwas aus, wenn …?', 'That would be really kind.|Das wäre super nett.',
    'Thanks in advance!|Vielen Dank im Voraus!', 'I owe you one.|Ich schulde dir was.', 'Gladly!|Gerne!', 'No big deal!|Kein Ding!',
  ], dialogue: [
    'A|Would you have a moment?|Hättest du kurz Zeit?', 'B|Of course. What’s up?|Klar. Was gibt’s?', 'A|Could you help me with my German?|Könntest du mir mit meinem Deutsch helfen?',
    'B|Gladly!|Gerne!', 'A|That would be really kind. I owe you one.|Das wäre super nett. Ich schulde dir was.', 'B|No big deal!|Kein Ding!',
  ], talk: { topic: 'Ask for 5 favours', prompts: ['Each request more polite than the last', 'Accept some, refuse some nicely', 'Thank each other properly'] } },

  { id: 28, stage: 5, title: 'Wishes & what-ifs', phrases: [
    'If I had time, …|Wenn ich Zeit hätte, …', 'I would like to …|Ich würde gern …', 'I wish you were here.|Ich wünschte, du wärst hier.', 'What would you do?|Was würdest du machen?',
    'If I were rich, …|Wenn ich reich wäre, …', 'Imagine we live in Berlin.|Stell dir vor, wir wohnen in Berlin.', 'That would be nice.|Das wäre schön.',
    'If only I had known!|Hätte ich das nur gewusst!', 'I would love to be …|Ich wäre gern …', 'If I were you, I would …|An deiner Stelle würde ich …',
  ], dialogue: [
    'A|I wish you were here.|Ich wünschte, du wärst hier.', 'B|Me too. If I had time, I would come.|Ich auch. Wenn ich Zeit hätte, würde ich kommen.', 'A|Imagine we live in Berlin.|Stell dir vor, wir wohnen in Berlin.',
    'B|That would be nice! What would you do?|Das wäre schön! Was würdest du machen?', 'A|I would like to work at a startup.|Ich würde gern bei einem Startup arbeiten.', 'B|And I would be a doctor in a big hospital.|Und ich wäre Arzt in einem großen Krankenhaus.',
  ], talk: { topic: 'What if?', prompts: ['If you won a million euros…', 'If you could live anywhere…', 'Give each other advice: “An deiner Stelle…”'] } },

  { id: 29, stage: 5, title: 'Us', phrases: [
    'We’re a good team.|Wir sind ein gutes Team.', 'I can hardly wait.|Ich kann es kaum erwarten.', 'When will we see each other again?|Wann sehen wir uns wieder?',
    'I’m counting the days.|Ich zähle die Tage.', 'I miss you. (you’re missing to me)|Du fehlst mir.', 'We’ll manage it together.|Wir schaffen das zusammen.',
    'I’m so glad you exist.|Ich bin so froh, dass es dich gibt.', 'Our anniversary|Unser Jahrestag', 'Let’s do something nice.|Lass uns etwas Schönes machen.',
    'I have a surprise for you.|Ich habe eine Überraschung für dich.', 'Forever.|Für immer.', 'Sleep well, my darling.|Schlaf gut, mein Schatz.',
  ], dialogue: [
    'A|When will we see each other again?|Wann sehen wir uns wieder?', 'B|In two weeks. I’m counting the days.|In zwei Wochen. Ich zähle die Tage.', 'A|I can hardly wait. I miss you.|Ich kann es kaum erwarten. Du fehlst mir.',
    'B|I have a surprise for you.|Ich habe eine Überraschung für dich.', 'A|We’re a good team.|Wir sind ein gutes Team.', 'B|Forever. Sleep well, my darling.|Für immer. Schlaf gut, mein Schatz.',
  ], talk: { topic: 'Just you two', prompts: ['Plan your anniversary, in German only', 'Say what you love about each other', 'Say good night 3 different ways'] } },

  { id: 30, stage: 5, title: 'Living in Germany', phrases: [
    'I have to register (my address).|Ich muss mich anmelden.', 'I’m looking for a flat.|Ich suche eine Wohnung.', 'How high is the rent?|Wie hoch ist die Miete?',
    'I have an appointment at the office.|Ich habe einen Termin beim Amt.', 'Where can I open an account?|Wo kann ich ein Konto eröffnen?', 'I need health insurance.|Ich brauche eine Krankenversicherung.',
    'The bus is on time.|Der Bus kommt pünktlich.', 'On Sundays everything is closed.|Sonntags ist alles geschlossen.', 'I’m getting used to it.|Ich gewöhne mich daran.',
    'I feel at home here.|Ich fühle mich hier zu Hause.', 'German is fun!|Deutsch macht Spaß!', 'We did it!|Wir haben es geschafft!',
  ], dialogue: [
    'A|How’s life in Germany?|Wie ist das Leben in Deutschland?', 'B|Good! I’m getting used to it.|Gut! Ich gewöhne mich daran.', 'A|And the flat?|Und die Wohnung?',
    'B|Small, but the rent is OK.|Klein, aber die Miete ist okay.', 'A|On Sundays everything is closed!|Sonntags ist alles geschlossen!', 'B|Yes, but I feel at home here. We did it!|Ja, aber ich fühle mich hier zu Hause. Wir haben es geschafft!',
  ], talk: { topic: 'First week in Germany', prompts: ['Register, find a flat, open an account', 'What surprises you?', 'Celebrate: you finished the course!'] } },
];

// ---- helpers ----
export const PHRASES = [];
for (const u of UNITS) {
  u.phrases.forEach((p, i) => {
    const [en, de] = p.split('|');
    PHRASES.push({ id: `u${u.id}p${i + 1}`, unit: u.id, stage: u.stage, en, de });
  });
}
export const PHRASE = Object.fromEntries(PHRASES.map((p) => [p.id, p]));
export function dialogueOf(unit) {
  return (UNITS.find((u) => u.id === unit) || { dialogue: [] }).dialogue.map((l) => { const [who, en, de] = l.split('|'); return { who, en, de }; });
}
export const stageUnits = (stage) => UNITS.filter((u) => u.stage === stage);
export const lastUnitOfStage = (stage) => Math.max(...stageUnits(stage).map((u) => u.id));
