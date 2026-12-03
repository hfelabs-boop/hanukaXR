import React, { useEffect, useState } from 'react';

type Lang = 'he' | 'en';
type Audience = 'engineers' | 'kids';

interface Step {
  icon: string;
  title: string;
  text: string;
}

type Topic = 'menorah' | 'donut';

/** One game explained: the same structure for the menorah and for the sufganiyah */
interface Topical {
  intro: Record<Audience, string>;
  pipeline: Record<Audience, string[]>;
  /** Caption under the landmark diagram */
  caption: Record<Audience, string>;
  steps: Record<Audience, Step[]>;
}

interface Content {
  title: string;
  open: string;
  topics: Record<Topic, string>;
  audience: Record<Audience, string>;
  donut: Topical;
  /** Labels in the mouth diagram */
  mouthLabels: { gap: string; width: string };
  intro: Record<Audience, string>;
  pipeline: Record<Audience, string[]>;
  handCaption: Record<Audience, string>;
  distanceLabel: string;
  steps: Record<Audience, Step[]>;
  close: string;
}

const CONTENT: Record<Lang, Content> = {
  he: {
    title: 'איך זה עובד?',
    open: 'איך זה עובד?',
    topics: { menorah: '🕎 חנוכייה', donut: '🍩 סופגנייה' },
    audience: { engineers: 'למהנדסים', kids: 'לילדים' },
    mouthLabels: { gap: 'פתיחה', width: 'רוחב' },
    donut: {
      intro: {
        engineers: 'אותה ראייה ממוחשבת בדפדפן, הפעם על הפנים: מצלמה ← Face Mesh ← פה ← נשיכה בסופגנייה תלת־ממדית. בלי התקנה, בלי שרת.',
        kids: 'המחשב רואה את הפנים שלכם דרך המצלמה. פותחים את הפה, סוגרים – ונשיכה! הסופגנייה מתכווצת, וגם הקלוריות נעלמות.',
      },
      pipeline: {
        engineers: ['📷 וידאו', '🧠 Face Mesh', '👄 4 נקודות פה', '📏 יחס פתיחה', '🍩 כיוון הראש', '🦷 נשיכה', '✨ חיתוך ב-Shader'],
        kids: ['📷 המצלמה מצלמת', '🧠 המחשב מוצא את הפה', '👄 פותחים וסוגרים', '🍩 נשיכה!'],
      },
      caption: {
        engineers: 'מתוך 468 נקודות הפנים משתמשים בארבע: שפה עליונה (13), שפה תחתונה (14) וזוויות הפה (78, 308). פתיחה = מרחק השפתיים חלקי רוחב הפה, כך שהיא לא תלויה במרחק מהמצלמה.',
        kids: 'המחשב מסמן נקודות על הפה: למעלה, למטה ובשתי הפינות. ככל שהפה נפתח יותר – הנקודות מתרחקות זו מזו!',
      },
      steps: {
        engineers: [
          {
            icon: '📷',
            title: 'קליטת וידאו',
            text: 'כמו בחנוכייה: המצלמה נפתחת בדפדפן והעיבוד נעשה מקומית במכשיר. שום תמונה לא נשלחת לשרת.',
          },
          {
            icon: '🧠',
            title: 'זיהוי הפנים (Face Mesh)',
            text: 'מודל Face Mesh של MediaPipe מחזיר 468 נקודות ציון לפנים. כשהפנים קטנות בתמונה (אתם רחוקים או בפינה) חותכים סביבן חלון ומריצים את המודל שוב עליו, כדי לזהות גם מרחוק.',
          },
          {
            icon: '📏',
            title: 'מדידת פתיחת הפה',
            text: 'יחס הפתיחה הוא מרחק השפה העליונה מהתחתונה חלקי רוחב הפה. הנורמליזציה לרוחב הפה מבטלת את ההשפעה של המרחק מהמצלמה והגודל של הפנים.',
          },
          {
            icon: '🦷',
            title: 'זיהוי נשיכה (היסטרזיס)',
            text: 'נשיכה נרשמת כשהיחס עולה מעל 0.32, והמערכת מתחמשת מחדש רק אחרי שהפה נסגר מתחת ל-0.14. הפער בין הספים מונע נשיכות כפולות מרעידות. יחס הפתיחה ברגע הנשיכה קובע את גודלה: פה פתוח מעט נוגס נגיסה קטנה, פה פתוח לרווחה – גדולה.',
          },
          {
            icon: '🎯',
            title: 'כיוון עם הראש',
            text: 'מיקום הפה בתמונה (הפוך כמו מראה, ומוגבר) מזיז טבעת כיוון שצפה לפני הסופגנייה. הטבעת ורודה כשהיא מחוץ לסופגנייה וירוקה כשנשיכה תפגע. את הסופגנייה עצמה אפשר לסובב בעכבר או באצבע.',
          },
          {
            icon: '✨',
            title: 'נשיכות בזמן אמת ב-Shader',
            text: 'כל נשיכה היא כדור (מרכז ורדיוס) במרחב של הסופגנייה. ב-Fragment Shader מושמטים (discard) כל הפיקסלים שבתוך אחד הכדורים, ובמקומם נראה פנים רך של בצק עם כיסי אוויר. הנשיכות נשמרות במערך קבוע של עד 24 כדורים ב-Uniform, כך שאין יצירת גאומטריה חדשה בכל נשיכה ואין עיכובים.',
          },
          {
            icon: '🏁',
            title: 'סיום',
            text: 'כשנאכלו 85% מהסופגנייה (או 24 נשיכות) המשחק מסתיים, מתנגנת מוזיקה ומופיעה ההודעה: "חסכתם 2000 קלוריות".',
          },
        ],
        kids: [
          {
            icon: '📷',
            title: 'המצלמה רואה את הפנים',
            text: 'המצלמה מצלמת אתכם המון פעמים בכל שנייה, והמחשב מחפש בכל תמונה את הפנים שלכם.',
          },
          {
            icon: '👄',
            title: 'המחשב מסתכל על הפה',
            text: 'הוא מסמן ארבע נקודות סביב הפה: למעלה, למטה ובשתי הפינות. כשהפה נפתח הנקודות מתרחקות, וכשסוגרים אותו הן נפגשות.',
          },
          {
            icon: '🍩',
            title: 'מכוונים עם הראש',
            text: 'מזיזים את הראש, והטבעת שצפה ליד הסופגנייה זזה איתכם. כשהיא ירוקה – הנשיכה תפגע בסופגנייה!',
          },
          {
            icon: '🦷',
            title: 'פותחים וסוגרים – אום!',
            text: 'פותחים את הפה ואז סוגרים אותו, ונוגסים נגיסה. פה קטן – נגיסה קטנה. פה פתוח רחב – נגיסה גדולה!',
          },
          {
            icon: '👆',
            title: 'אפשר גם להסתובב',
            text: 'מחליקים עם האצבע (או העכבר) על המסך כדי להסתובב סביב הסופגנייה ולבחור מאיפה לנגוס.',
          },
          {
            icon: '🎉',
            title: 'הסופגנייה נגמרה!',
            text: 'כשכמעט הכול נאכל – חוגגים! ומה הכי טוב? חסכתם 2000 קלוריות, כי הסופגנייה הייתה רק על המסך.',
          },
          {
            icon: '🔒',
            title: 'הסוד נשאר אצלכם',
            text: 'התמונות מהמצלמה נשארות רק במכשיר שלכם. אף אחד אחר לא רואה אותן.',
          },
        ],
      },
    },
    intro: {
      engineers: 'ראייה ממוחשבת בזמן אמת בדפדפן: מצלמה ← רשת נוירונים ← מחווה ← עולם תלת־ממדי. בלי התקנה, בלי שרת.',
      kids: 'המחשב רואה את היד שלכם דרך המצלמה, ומזיז נר מצויר בדיוק כמו שאתם מזיזים את היד!',
    },
    pipeline: {
      engineers: ['📷 וידאו', '🧠 MediaPipe', '✋ 21 נקודות ציון', '🤏 זיהוי צביטה', '🕯️ מיפוי לתלת־ממד', '🎯 בדיקת פגיעה', '🔥 הדלקה'],
      kids: ['📷 המצלמה מצלמת', '🧠 המחשב מוצא את היד', '🤏 צביטה תופסת את הנר', '🔥 הנר נדלק!'],
    },
    handCaption: {
      engineers: 'המודל מחזיר 21 נקודות ציון לכל יד. צביטה = המרחק בין נקודה 4 (אגודל) לנקודה 8 (אצבע מורה) קטן מסף.',
      kids: 'המחשב מסמן 21 נקודות על היד. כשהנקודה של האגודל והנקודה של האצבע נפגשות – תפסתם את הנר!',
    },
    distanceLabel: 'מרחק',
    steps: {
      engineers: [
        {
          icon: '📷',
          title: 'קליטת וידאו',
          text: 'הדפדפן פותח את המצלמה (getUserMedia) ומזרים פריימים ברזולוציה של 640×480. כל העיבוד נעשה מקומית במכשיר – שום תמונה לא נשלחת לשרת.',
        },
        {
          icon: '🧠',
          title: 'זיהוי נקודות ציון (Landmarks)',
          text: 'כל פריים עובר ברשת נוירונים של MediaPipe שרצה בדפדפן באמצעות WebAssembly ו-WebGL. במצב ידיים: גלאי כף יד ואחריו מודל שמחזיר 21 נקודות ציון מנורמלות (0–1). במצב פנים: Face Mesh עם 468 נקודות, מתוכן משתמשים בקצה האף.',
        },
        {
          icon: '🤏',
          title: 'זיהוי מחוות הצביטה',
          text: 'מחשבים את המרחק הדו־ממדי בין קצה האגודל (נקודה 4) לקצה האצבע המורה (נקודה 8). מתחת ל-0.05 – "אחיזה"; מעל 0.07 – "שחרור". הפער בין הספים (היסטרזיס) מונע הבהוב. במצב פנים הנר אחוז תמיד.',
        },
        {
          icon: '🗺️',
          title: 'מיפוי לעולם התלת־ממדי',
          text: 'נקודת האחיזה ממופה מקואורדינטות התמונה אל מישור בעומק קבוע בסצנה, עם היפוך ציר X (כמו מראה) והגבר של ‎×1.4 כדי להגיע לכל הנרות בלי למתוח את היד. תנועות ראש מוגברות פי 2.5 אופקית ופי 5 אנכית.',
        },
        {
          icon: '〰️',
          title: 'החלקה וכיוון',
          text: 'מיקום הנר מתקרב ליעד ב-20% בכל פריים (אינטרפולציה לינארית) כדי לסנן רעידות. הטיית הנר נגזרת מהווקטור שבין שורש כף היד למפרק האצבע האמצעית, ומוחלקת באינטרפולציה כדורית (SLERP).',
        },
        {
          icon: '🎯',
          title: 'בדיקת פגיעה והשהיה',
          text: 'בכל פריים נמדד המרחק במישור XY בין קצה הלהבה לפתיל של כל נר כבוי. מרחק קטן מרדיוס הפגיעה מפעיל טיימר; בסיומו (שנייה אחת כברירת מחדל) הנר נדלק. השמש נמצא ביד המשתמש מההתחלה – כשכל הנרות דולקים מחזיקים אותו מעל מקומו במרכז החנוכייה למשך 2 שניות כדי להניח אותו.',
        },
        {
          icon: '✨',
          title: 'רינדור',
          text: 'הסצנה מצוירת ב-three.js דרך React Three Fiber: חומרים פיזיקליים (PBR) עם מפת סביבה HDR, להבות ב-Shader ייעודי (GLSL) ואפקט Bloom. נתוני המעקב נשמרים מחוץ ל-React, כך שלולאת הרינדור אינה גורמת לרינדור מחדש של הממשק. איכות הגרפיקה מותאמת אוטומטית ליכולת המכשיר.',
        },
      ],
      kids: [
        {
          icon: '📷',
          title: 'המצלמה היא העיניים של המחשב',
          text: 'המצלמה מצלמת אתכם המון פעמים בכל שנייה – כמו סרט.',
        },
        {
          icon: '🧠',
          title: 'מוח קטן שמחפש ידיים',
          text: 'תוכנה חכמה מסתכלת על כל תמונה ומוצאת את היד שלכם. היא מסמנת עליה 21 נקודות – כמו במשחק "חבר את הנקודות": בקצות האצבעות, במפרקים ובשורש כף היד.',
        },
        {
          icon: '🤏',
          title: 'צביטה = לתפוס',
          text: 'כשהאגודל והאצבע נוגעים זה בזה, המחשב מבין שתפסתם את השמש. פתחתם את האצבעות? הנר נעלם.',
        },
        {
          icon: '🪞',
          title: 'כמו מראה',
          text: 'הזזתם את היד ימינה – הנר זז ימינה. הרמתם אותה – הנר עולה. המחשב מעתיק את התנועה שלכם לעולם המצויר.',
        },
        {
          icon: '🔥',
          title: 'סופרים – והנר נדלק',
          text: 'מקרבים את הלהבה לפתיל ומחכים שהמספר על המסך יגיע לאפס. הנר נדלק!',
        },
        {
          icon: '🕎',
          title: 'השמש חוזר הביתה',
          text: 'השמש הוא הנר שנמצא ביד שלכם. אחרי שכל הנרות דולקים, מניחים אותו במקום המיוחד שלו באמצע החנוכייה – וחוגגים!',
        },
        {
          icon: '🔒',
          title: 'הסוד נשאר אצלכם',
          text: 'התמונות מהמצלמה נשארות רק במכשיר שלכם. אף אחד אחר לא רואה אותן.',
        },
      ],
    },
    close: 'סגירה',
  },
  en: {
    title: 'How does it work?',
    open: 'How does it work?',
    topics: { menorah: '🕎 Menorah', donut: '🍩 Sufganiyah' },
    audience: { engineers: 'For engineers', kids: 'For kids' },
    mouthLabels: { gap: 'open', width: 'width' },
    donut: {
      intro: {
        engineers: 'The same in-browser computer vision, this time on the face: camera → Face Mesh → mouth → a bite out of a 3D sufganiyah. No install, no server.',
        kids: 'The computer sees your face through the camera. Open your mouth, close it - chomp! The sufganiyah gets smaller, and the calories disappear too.',
      },
      pipeline: {
        engineers: ['📷 Video', '🧠 Face Mesh', '👄 4 mouth points', '📏 Open ratio', '🍩 Head aim', '🦷 Bite', '✨ Shader cut-out'],
        kids: ['📷 Camera takes pictures', '🧠 Computer finds your mouth', '👄 Open and close', '🍩 Bite!'],
      },
      caption: {
        engineers: 'Of the 468 face landmarks, four are used: upper lip (13), lower lip (14) and the mouth corners (78, 308). Openness = lip gap divided by mouth width, so it does not depend on how far you sit from the camera.',
        kids: 'The computer puts dots on your mouth: top, bottom and the two corners. The wider you open, the further the dots move apart!',
      },
      steps: {
        engineers: [
          {
            icon: '📷',
            title: 'Video capture',
            text: 'Like the menorah: the browser opens the camera and everything is processed locally on the device. No image is sent to a server.',
          },
          {
            icon: '🧠',
            title: 'Face detection (Face Mesh)',
            text: 'MediaPipe Face Mesh returns 468 landmarks for the face. When the face is small in the frame (you are far away, or in a corner) a window is cropped around it and the model is run on that crop again, so it also works from a distance.',
          },
          {
            icon: '📏',
            title: 'Measuring mouth opening',
            text: 'The open ratio is the distance between the upper and lower lip divided by the mouth width. Normalizing by mouth width removes the effect of how far away you are and how big your face is.',
          },
          {
            icon: '🦷',
            title: 'Bite detection (hysteresis)',
            text: 'A bite is registered when the ratio rises above 0.32, and the detector re-arms only after the mouth closes below 0.14. The gap between the thresholds prevents double bites from jitter. The ratio at the moment of the bite sets its size: a slightly open mouth takes a small bite, a wide-open mouth a big one.',
          },
          {
            icon: '🎯',
            title: 'Aiming with your head',
            text: 'The mouth position in the image (mirrored, and amplified) moves an aim ring floating in front of the sufganiyah. The ring is pink when it is off the sufganiyah and green when a bite would land. The sufganiyah itself can be turned with the mouse or a finger.',
          },
          {
            icon: '✨',
            title: 'Real-time bites in a shader',
            text: 'Each bite is a sphere (center and radius) in the sufganiyah\'s local space. The fragment shader discards every pixel inside any of the spheres and shows soft crumb with air pockets in its place. The bites live in a fixed uniform array of up to 24 spheres, so no geometry is created per bite and there are no hitches.',
          },
          {
            icon: '🏁',
            title: 'The finish',
            text: 'When 85% of the sufganiyah has been eaten (or after 24 bites) the game ends, the music plays and "You saved 2000 calories" appears.',
          },
        ],
        kids: [
          {
            icon: '📷',
            title: 'The camera sees your face',
            text: 'The camera takes pictures of you lots of times every second, and the computer looks for your face in each one.',
          },
          {
            icon: '👄',
            title: 'The computer watches your mouth',
            text: 'It puts four dots around your mouth: top, bottom and the two corners. When you open up, the dots move apart; when you close, they meet.',
          },
          {
            icon: '🍩',
            title: 'Aim with your head',
            text: 'Move your head and the ring floating by the sufganiyah moves with you. When it turns green - your bite will land on the sufganiyah!',
          },
          {
            icon: '🦷',
            title: 'Open, close - chomp!',
            text: 'Open your mouth and then close it to take a bite. Small mouth - small bite. Wide open - a big bite!',
          },
          {
            icon: '👆',
            title: 'You can turn it, too',
            text: 'Slide a finger (or the mouse) on the screen to go around the sufganiyah and pick where to bite.',
          },
          {
            icon: '🎉',
            title: 'The sufganiyah is gone!',
            text: 'When almost everything is eaten - celebrate! And the best part? You saved 2000 calories, because the sufganiyah was only on the screen.',
          },
          {
            icon: '🔒',
            title: 'Your secret stays with you',
            text: 'The camera pictures stay only on your device. Nobody else sees them.',
          },
        ],
      },
    },
    intro: {
      engineers: 'Real-time computer vision in the browser: camera → neural network → gesture → 3D world. No install, no server.',
      kids: 'The computer sees your hand through the camera and moves a drawn candle exactly the way you move your hand!',
    },
    pipeline: {
      engineers: ['📷 Video', '🧠 MediaPipe', '✋ 21 landmarks', '🤏 Pinch detection', '🕯️ Map to 3D', '🎯 Hit test', '🔥 Light'],
      kids: ['📷 Camera takes pictures', '🧠 Computer finds your hand', '🤏 Pinch grabs the candle', '🔥 The candle lights!'],
    },
    handCaption: {
      engineers: 'The model returns 21 landmarks per hand. Pinch = distance between point 4 (thumb tip) and point 8 (index tip) below a threshold.',
      kids: 'The computer marks 21 dots on your hand. When the thumb dot and the pointer-finger dot meet - you grabbed the candle!',
    },
    distanceLabel: 'distance',
    steps: {
      engineers: [
        {
          icon: '📷',
          title: 'Video capture',
          text: 'The browser opens the camera (getUserMedia) and streams 640×480 frames. All processing happens locally on the device - no image is ever sent to a server.',
        },
        {
          icon: '🧠',
          title: 'Landmark detection',
          text: 'Each frame goes through a MediaPipe neural network running in the browser on WebAssembly and WebGL. Hand mode: a palm detector followed by a model that returns 21 normalized (0–1) landmarks. Face mode: Face Mesh with 468 points, of which the nose tip is used.',
        },
        {
          icon: '🤏',
          title: 'Pinch gesture',
          text: 'The 2D distance between the thumb tip (point 4) and the index fingertip (point 8) is measured. Below 0.05 means "grab"; above 0.07 means "release". The gap between the thresholds (hysteresis) prevents flicker. In face mode the candle is always held.',
        },
        {
          icon: '🗺️',
          title: 'Mapping into the 3D world',
          text: 'The grab point is mapped from image coordinates onto a plane at a fixed depth in the scene, with the X axis flipped (like a mirror) and a ×1.4 gain so every candle can be reached without stretching. Head movements are amplified ×2.5 horizontally and ×5 vertically.',
        },
        {
          icon: '〰️',
          title: 'Smoothing and orientation',
          text: 'The candle moves 20% of the way to its target every frame (linear interpolation) to filter out jitter. Its tilt comes from the vector between the wrist and the middle-finger knuckle, smoothed with spherical interpolation (SLERP).',
        },
        {
          icon: '🎯',
          title: 'Hit test and dwell',
          text: 'Every frame, the XY-plane distance between the flame tip and the wick of each unlit candle is measured. Inside the hit radius a timer starts; when it ends (1 second by default) the candle lights. The Shamash is in the player\'s hand from the start - once all candles are lit, hold it over its place at the center of the menorah for 2 seconds to set it down.',
        },
        {
          icon: '✨',
          title: 'Rendering',
          text: 'The scene is drawn with three.js through React Three Fiber: physically based (PBR) materials with an HDR environment map, flames in a custom GLSL shader, and a bloom pass. Tracking data lives outside React, so the render loop never re-renders the UI. Graphics quality adapts automatically to the device.',
        },
      ],
      kids: [
        {
          icon: '📷',
          title: 'The camera is the computer\'s eyes',
          text: 'The camera takes pictures of you lots of times every second - like a movie.',
        },
        {
          icon: '🧠',
          title: 'A little brain that looks for hands',
          text: 'A smart program looks at every picture and finds your hand. It marks 21 dots on it - like a connect-the-dots game: on your fingertips, your knuckles and your wrist.',
        },
        {
          icon: '🤏',
          title: 'Pinch = grab',
          text: 'When your thumb and pointer finger touch, the computer knows you grabbed the Shamash. Open your fingers? The candle disappears.',
        },
        {
          icon: '🪞',
          title: 'Just like a mirror',
          text: 'Move your hand to the right - the candle moves right. Lift it up - the candle goes up. The computer copies your movement into the drawn world.',
        },
        {
          icon: '🔥',
          title: 'Count down - and it lights',
          text: 'Bring the flame to the wick and wait until the number on the screen reaches zero. The candle lights up!',
        },
        {
          icon: '🕎',
          title: 'The Shamash goes home',
          text: 'The Shamash is the candle in your hand. After all the candles are lit, put it in its special place in the middle of the menorah - and celebrate!',
        },
        {
          icon: '🔒',
          title: 'Your secret stays with you',
          text: 'The camera pictures stay only on your device. Nobody else sees them.',
        },
      ],
    },
    close: 'Close',
  },
};

export const howItWorksLabel = (lang: Lang) => CONTENT[lang].open;

// Schematic of the 21 MediaPipe hand landmarks (index = landmark number)
const HAND_POINTS: [number, number][] = [
  [50, 92],
  [36, 83], [26, 72], [20, 60], [22, 46],
  [38, 52], [35, 36], [33, 26], [32, 17],
  [50, 49], [50, 31], [50, 20], [50, 10],
  [61, 52], [64, 36], [66, 26], [67, 18],
  [71, 58], [77, 46], [80, 38], [83, 31],
];
const HAND_BONES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const HandDiagram: React.FC<{ distanceLabel: string }> = ({ distanceLabel }) => (
  <svg viewBox="0 0 100 100" className="w-36 h-36 md:w-44 md:h-44 shrink-0" role="img" aria-label="21 hand landmarks">
    {HAND_BONES.map(([a, b]) => (
      <line key={`${a}-${b}`} x1={HAND_POINTS[a][0]} y1={HAND_POINTS[a][1]} x2={HAND_POINTS[b][0]} y2={HAND_POINTS[b][1]} stroke="#22c55e" strokeWidth={1.4} strokeLinecap="round" />
    ))}
    {/* Pinch distance between thumb tip (4) and index tip (8) */}
    <line x1={HAND_POINTS[4][0]} y1={HAND_POINTS[4][1]} x2={HAND_POINTS[8][0]} y2={HAND_POINTS[8][1]} stroke="#fbbf24" strokeWidth={1.2} strokeDasharray="2.5 2" />
    {HAND_POINTS.map(([x, y], i) => {
      const key = i === 4 || i === 8;
      return <circle key={i} cx={x} cy={y} r={key ? 3.2 : 1.9} fill={key ? '#fbbf24' : '#ef4444'} stroke={key ? '#fff' : 'none'} strokeWidth={0.6} />;
    })}
    <text x={10} y={43} fontSize={7} fill="#fbbf24" fontWeight="bold" textAnchor="middle" direction="ltr">4</text>
    <text x={25} y={12} fontSize={7} fill="#fbbf24" fontWeight="bold" textAnchor="middle" direction="ltr">8</text>
    <text x={14} y={27} fontSize={6} fill="#fde68a" textAnchor="middle">{distanceLabel}</text>
  </svg>
);

// Schematic of the mouth landmarks used for biting (Face Mesh points 13, 14, 78 and 308)
const MouthDiagram: React.FC<{ labels: { gap: string; width: string } }> = ({ labels }) => (
  <svg viewBox="0 0 100 100" className="w-36 h-36 md:w-44 md:h-44 shrink-0" role="img" aria-label="mouth landmarks">
    <path d="M14 52 C 30 30, 70 30, 86 52 C 70 78, 30 78, 14 52 Z" fill="#7f1d1d" stroke="#fca5a5" strokeWidth={1.6} strokeLinejoin="round" />
    <path d="M14 52 C 30 44, 70 44, 86 52" fill="none" stroke="#fecaca" strokeWidth={1.2} opacity={0.7} />
    {/* width: corners 78 and 308 */}
    <line x1={14} y1={90} x2={86} y2={90} stroke="#fbbf24" strokeWidth={1.2} strokeDasharray="2.5 2" />
    <line x1={14} y1={86} x2={14} y2={94} stroke="#fbbf24" strokeWidth={1.2} />
    <line x1={86} y1={86} x2={86} y2={94} stroke="#fbbf24" strokeWidth={1.2} />
    <text x={50} y={99} fontSize={7} fill="#fde68a" textAnchor="middle">{labels.width}</text>
    {/* opening: lips 13 and 14 */}
    <line x1={50} y1={39} x2={50} y2={68} stroke="#fbbf24" strokeWidth={1.2} strokeDasharray="2.5 2" />
    <text x={63} y={55} fontSize={7} fill="#fde68a" textAnchor="start">{labels.gap}</text>
    {[
      [50, 39, '13'],
      [50, 68, '14'],
      [14, 52, '78'],
      [86, 52, '308'],
    ].map(([x, y, n]) => (
      <g key={n}>
        <circle cx={x as number} cy={y as number} r={3.2} fill="#fbbf24" stroke="#fff" strokeWidth={0.6} />
        <text x={(x as number) + (n === '78' ? -1 : n === '308' ? 1 : -6)} y={(y as number) + (n === '13' ? -6 : n === '14' ? 12 : -7)} fontSize={6.5} fill="#fbbf24" fontWeight="bold" textAnchor="middle" direction="ltr">{n}</text>
      </g>
    ))}
  </svg>
);

interface HowItWorksProps {
  lang: Lang;
  onClose: () => void;
  /** Which game to explain first (the one being played) */
  initialTopic?: Topic;
}

/** "How does it work?" dialog: the same mechanism explained for engineers or for kids. */
export const HowItWorks: React.FC<HowItWorksProps> = ({ lang, onClose, initialTopic = 'menorah' }) => {
  const [audience, setAudience] = useState<Audience>('engineers');
  const [topic, setTopic] = useState<Topic>(initialTopic);
  const c = CONTENT[lang];
  const isDonut = topic === 'donut';
  const t = isDonut
    ? c.donut
    : { intro: c.intro, pipeline: c.pipeline, caption: c.handCaption, steps: c.steps };
  const isRTL = lang === 'he';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-3 md:p-6 bg-black/70 pointer-events-auto"
      onClick={onClose}
      dir={isRTL ? 'rtl' : 'ltr'}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={c.title}
        className="bg-slate-900 border border-slate-600 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col text-start"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Which game */}
        <div className="flex px-4 md:px-6 pt-3 gap-2" role="tablist" aria-label={c.title}>
          {(['menorah', 'donut'] as Topic[]).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              data-topic={k}
              aria-selected={topic === k}
              onClick={() => setTopic(k)}
              className={`flex-1 sm:flex-none px-4 py-1.5 rounded-xl text-sm md:text-base font-bold border transition ${topic === k ? 'bg-amber-500/20 border-amber-400 text-amber-200' : 'bg-slate-800 border-slate-600 text-gray-400 hover:text-white'}`}
            >
              {c.topics[k]}
            </button>
          ))}
        </div>

        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 md:px-6 py-3 border-b border-white/10">
          <h2 className="text-xl md:text-2xl font-bold text-amber-400">{c.title}</h2>
          <div className="flex items-center gap-3">
            {/* Audience toggle */}
            <div className="flex rounded-full bg-slate-800 border border-slate-600 p-1" role="tablist">
              {(['engineers', 'kids'] as Audience[]).map((a) => (
                <button
                  key={a}
                  type="button"
                  role="tab"
                  aria-selected={audience === a}
                  onClick={() => setAudience(a)}
                  className={`px-3 md:px-4 py-1 rounded-full text-sm font-bold transition ${audience === a ? 'bg-amber-500 text-white shadow' : 'text-gray-400 hover:text-white'}`}
                >
                  {a === 'engineers' ? '👩‍💻' : '🧒'} {c.audience[a]}
                </button>
              ))}
            </div>
            <button type="button" onClick={onClose} aria-label={c.close} className="w-8 h-8 rounded-full text-gray-400 hover:text-white hover:bg-white/10">✕</button>
          </div>
        </div>

        {/* Body */}
        <div className={`overflow-y-auto px-4 md:px-6 py-4 flex flex-col gap-4 ${audience === 'kids' ? 'text-base md:text-lg' : 'text-sm md:text-base'}`}>
          <p className="text-gray-200">{t.intro[audience]}</p>

          {/* Pipeline */}
          <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
            {t.pipeline[audience].map((label, i) => (
              <React.Fragment key={label}>
                {i > 0 && <span className="text-amber-500 font-bold" aria-hidden="true">{isRTL ? '←' : '→'}</span>}
                <span className="px-2.5 py-1 rounded-full bg-blue-900/40 border border-blue-500/30 text-blue-100 text-xs md:text-sm whitespace-nowrap">{label}</span>
              </React.Fragment>
            ))}
          </div>

          {/* Hand landmarks */}
          <div className="flex flex-col sm:flex-row items-center gap-3 bg-black/30 rounded-xl p-3 border border-white/10">
            {isDonut ? <MouthDiagram labels={c.mouthLabels} /> : <HandDiagram distanceLabel={c.distanceLabel} />}
            <p className="text-gray-300">{t.caption[audience]}</p>
          </div>

          {/* Steps */}
          <ol className="flex flex-col gap-3">
            {t.steps[audience].map((step, i) => (
              <li key={step.title} className="flex gap-3 items-start">
                <span className="shrink-0 w-10 h-10 rounded-full bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-xl" aria-hidden="true">{step.icon}</span>
                <div>
                  <p className="font-bold text-amber-300">{i + 1}. {step.title}</p>
                  <p className="text-gray-300 leading-relaxed">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
};
