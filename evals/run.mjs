// Replays a meeting from the command line:
//
//   bun evals/run.mjs [file.md] [--pace fast|normal|calm] [--me "…"] [--terms "…"]
//     --url http://localhost:11434/v1 --model qwen3   an OpenAI-compatible model (key: EVAL_KEY)
//     --command "claude -p --model haiku"             a command: the system prompt and what is sent on its stdin
//
// Without a file, the made-up meeting (launch.ts), scored by its facts.
// Without a model, the one of rules (rules.ts). A real model is sent
// what the file says.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import en from "../i18n/en.json";
import zhCN from "../i18n/zh-CN.json";
import zhTW from "../i18n/zh-TW.json";
import { TOKENS } from "../src/assist";
import { linesOf } from "../src/note";
import { ABOUT, FACTS, LAUNCH, states } from "./launch";
import { replay, show } from "./replay";
import { rules } from "./rules";

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const [pace, me, terms, url, model, command] = ["pace", "me", "terms", "url", "model", "command"].map(option);
const file = args[0];

const timed = (answer) => async (read, messages) => {
  const from = Date.now();
  return { text: await answer(read, messages), ms: Date.now() - from };
};

const http = timed(async (read, messages) => {
  const r = await fetch(`${url}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(process.env.EVAL_KEY && { authorization: `Bearer ${process.env.EVAL_KEY}` }) },
    body: JSON.stringify({ model, messages, temperature: 0.3, max_tokens: TOKENS[read] }),
  });
  if (!r.ok) throw new Error(`answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return (await r.json()).choices[0].message.content;
});

const piped = timed((_read, messages) => new Promise((resolve, reject) => {
  const child = spawn(command, { shell: true, stdio: ["pipe", "pipe", "inherit"] });
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  child.on("close", (code) => (code ? reject(new Error(`${command} ended with ${code}: ${out.slice(0, 200)}`)) : resolve(out)));
  child.stdin.end(messages.map((m) => m.content).join("\n\n"));
}));

const all = (key) => [en, zhCN, zhTW].map((c) => c[key]);
const titles = {
  summary: all("note.summary"), parts: all("note.parts"), mine: all("note.mine"), answers: all("note.answers"),
  transcript: all("note.transcript"), me: all("who.me"), them: all("who.them"), speaker: all("who.speaker"),
};
const lines = file ? linesOf(readFileSync(file, "utf8"), titles) : LAUNCH;
if (!lines) throw new Error(`${file} has no meeting transcript.`);

const report = await replay(lines, {
  answer: url ? http : command ? piped : rules(),
  about: file ? { me: me ?? "", terms: terms ?? "" } : ABOUT,
  pace,
});
console.log(show(report));
if (!file) {
  const { decisions, todos } = report.result;
  console.log("\n# Facts");
  for (const f of FACTS) console.log(`${states(f.kind === "decision" ? decisions : todos, f) ? "kept" : "LOST"}  ${f.at}  ${f.what}`);
}
