// Generates the sample audio clips used by the "Or use sample audio recording"
// button on the Upload page. Each clip is a moderated usability-testing session
// covering the tasks in public/sample-data/hypothesis-1.txt: the moderator gives
// each task and asks for a 1-7 SEQ rating, then reads the 10 SUS statements.
// Every line is spoken separately in the right voice and the MP3s are joined.
// Run with:
//   node --env-file=.env.local scripts/generate-sample-audio.mjs [filename ...]
// Pass clip filenames (e.g. interview-audio-1.mp3) to regenerate only those.
import { writeFile } from "node:fs/promises";
import path from "node:path";
import OpenAI from "openai";

const client = new OpenAI();
const outDir = path.join(process.cwd(), "public", "sample-data");

const MODERATOR_VOICE = "onyx";

const SUS_STATEMENTS = [
  "I think that I would like to use this system frequently.",
  "I found the system unnecessarily complex.",
  "I thought the system was easy to use.",
  "I think that I would need the support of a technical person to be able to use this system.",
  "I found the various functions in this system were well integrated.",
  "I thought there was too much inconsistency in this system.",
  "I would imagine that most people would learn to use this system very quickly.",
  "I found the system very cumbersome to use.",
  "I felt very confident using the system.",
  "I needed to learn a lot of things before I could get going with this system.",
];

const SUS_WORDS = {
  1: "I'd say one, strongly disagree.",
  2: "I'd say two, disagree.",
  3: "I'd say three, neutral.",
  4: "I'd say four, agree.",
  5: "I'd say five, strongly agree.",
};

const ORDINALS = ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];

const SEQ_QUESTION = "On a scale of one, very difficult, to seven, very easy, how easy was that?";

function m(text) {
  return { speaker: "moderator", text };
}
function p(text) {
  return { speaker: "participant", text };
}

function susSection(answers) {
  return [
    m("To finish, I'll read ten statements. Please answer each from one, strongly disagree, to five, strongly agree."),
    ...answers.flatMap((answer, i) => [
      m(`${ORDINALS[i]}. ${SUS_STATEMENTS[i]}`),
      p(SUS_WORDS[answer]),
    ]),
    m("That's everything. Thank you so much for your time."),
  ];
}

// Expected extraction per clip (task: SEQ / success, then SUS):
//   audio-1: Open 6 Y, Fill 3 Y, Upload 3 N, Submit 5 Y, Check 2 N, SUS 82.5
//   audio-2: Open 7 Y, Fill 6 Y, Upload 6 Y, Submit 5 Y, Check 1 N, SUS 77.5
//   audio-3: Open 6 Y, Fill 2 N, Upload 5 Y, Submit 3 Y, Check 4 Y, SUS 82.5
// Average SUS across the three clips: 80.8.
const clips = [
  {
    filename: "interview-audio-1.mp3",
    voice: "alloy",
    lines: [
      m("Thanks for joining today. You'll be trying to open a new account. First task: starting from the home page, begin a new account application."),
      p("Okay, there's an Open an account button right at the top. I'll click that. And I'm on the first form."),
      m(SEQ_QUESTION),
      p("I'd give that a six."),
      m("Next, fill in your personal details and continue to the next screen."),
      p("Name, date of birth, address. Done. Now where do I click next? The steps aren't laid out clearly. I'm going back and forth between screens looking for the continue button. Oh, there it is, off to the side. Okay, I'm through."),
      m(SEQ_QUESTION),
      p("I'd give that a three."),
      m("Now please upload a photo of your ID."),
      p("Choose file, pick the photo, upload. And it just went back to the same screen. There's no confirmation it actually went through. I'll refresh the page. Refresh again. I honestly can't tell if it worked."),
      m(SEQ_QUESTION),
      p("I'd give that a three."),
      m("Please review your details and submit the application."),
      p("Review page looks right. Submit. Okay, it says submitted."),
      m(SEQ_QUESTION),
      p("I'd give that a five."),
      m("Last task: find out what happens next with your application and when you'll hear back."),
      p("The confirmation page just says thank you. I'm checking the menu, my account page. There's nothing telling me the status. I can't find it, I give up on this one."),
      m(SEQ_QUESTION),
      p("I'd give that a two."),
      ...susSection([4, 1, 4, 2, 5, 2, 4, 1, 4, 2]),
    ],
  },
  {
    filename: "interview-audio-2.mp3",
    voice: "nova",
    lines: [
      m("Welcome, and thanks for helping us out. First task: starting from the home page, begin a new account application."),
      p("Easy, Open an account is right there. Clicked it, I'm on the form."),
      m(SEQ_QUESTION),
      p("I'd give that a seven."),
      m("Next, fill in your personal details and continue to the next screen."),
      p("Name, date of birth, address. Continue is right under the form. Done."),
      m(SEQ_QUESTION),
      p("I'd give that a six."),
      m("Now please upload a photo of your ID."),
      p("Upload. Nice, it shows a little preview and a green tick. That's clear."),
      m(SEQ_QUESTION),
      p("I'd give that a six."),
      m("Please review your details and submit the application."),
      p("Looks right. Submit. It says submitted, done."),
      m(SEQ_QUESTION),
      p("I'd give that a five."),
      m("Last task: find out what happens next with your application and when you'll hear back."),
      p("Hmm. This is what frustrates me. I've submitted, and now I'm just sitting here wondering if I should wait for an email or call someone. There's no status page anywhere. I really can't find it. I give up."),
      m(SEQ_QUESTION),
      p("I'd give that a one. A simple status page would have saved me a lot of anxiety."),
      ...susSection([4, 2, 4, 1, 4, 2, 4, 2, 4, 2]),
    ],
  },
  {
    filename: "interview-audio-3.mp3",
    voice: "fable",
    lines: [
      m("Thanks for coming in. I know you're a teacher, so we'll keep this quick. First task: starting from the home page, begin a new account application."),
      p("I'm doing this on my lunch break, so I've only got about twenty minutes. Open an account, there it is. I'm in."),
      m(SEQ_QUESTION),
      p("I'd give that a six."),
      m("Next, fill in your personal details and continue to the next screen."),
      p("Okay, filling it in. Sorry, a student just came by with a question. And now I'm back, and the form didn't save my progress. Everything's gone, I'd have to start completely over. I've run out of time, I can't finish this one."),
      m("That's fine, I'll fill that part in for you so we can continue."),
      m(SEQ_QUESTION),
      p("I'd give that a two."),
      m("Now please upload a photo of your ID."),
      p("Upload. Okay, it shows the file name and says uploaded. That's clear enough."),
      m(SEQ_QUESTION),
      p("I'd give that a five."),
      m("Please review your details and submit the application."),
      p("It's asking for a reference number. I have no idea if that means my ID number or something else. As a teacher I read instructions closely every day, and even I can't tell. I'll guess my ID number. Submit. It went through."),
      m(SEQ_QUESTION),
      p("I'd give that a three. If this were homework I'd have marked that field unclear."),
      m("Last task: find out what happens next with your application and when you'll hear back."),
      p("There's a line on the confirmation page saying they'll be in touch within five working days. So I know when to expect an answer."),
      m(SEQ_QUESTION),
      p("I'd give that a four."),
      ...susSection([4, 2, 5, 1, 4, 2, 4, 1, 4, 2]),
    ],
  },
];

async function speak(text, voice) {
  const response = await client.audio.speech.create({
    model: "tts-1",
    voice,
    input: text,
  });
  return Buffer.from(await response.arrayBuffer());
}

const only = process.argv.slice(2);
const selected = only.length > 0 ? clips.filter((c) => only.includes(c.filename)) : clips;

for (const clip of selected) {
  const parts = [];
  for (const line of clip.lines) {
    const voice = line.speaker === "moderator" ? MODERATOR_VOICE : clip.voice;
    parts.push(await speak(line.text, voice));
  }
  await writeFile(path.join(outDir, clip.filename), Buffer.concat(parts));
  console.log(`Wrote ${clip.filename} (${clip.lines.length} lines)`);
}
