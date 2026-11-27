#!/usr/bin/env node
// Runs real voice recordings through the running app, exactly like a push-to-talk press:
// audio → /api/stt (Sarvam, then OpenAI) → /api/utterance (the Hinglish parser) → reply.
//
//   node scripts/try-recordings.mjs ../recordings            every audio file in a folder, in name order
//   node scripts/try-recordings.mjs a.m4a b.ogg --reset      specific files; --reset starts from the seed data
//   node scripts/try-recordings.mjs ../recordings --url http://localhost:3000
//
// Needs the app running with a Sarvam or OpenAI key (`docker compose up` with a .env file).
// Any format works (WhatsApp .opus/.ogg, Voice Memos .m4a, .mp3, .wav): files are converted to
// 16 kHz mono WAV with ffmpeg, or macOS afconvert when ffmpeg is missing. Keep one phrase per file.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { join, basename, extname } from 'node:path';
import { tmpdir } from 'node:os';

const AUDIO = new Set(['.wav', '.m4a', '.mp3', '.ogg', '.opus', '.aac', '.webm', '.mp4', '.flac', '.amr', '.caf', '.aiff']);
const args = process.argv.slice(2);
const urlAt = args.indexOf('--url');
const base = urlAt >= 0 ? args[urlAt + 1] : 'http://localhost:3000';
const reset = args.includes('--reset');
const inputs = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--url');

if (!inputs.length) {
  console.error('Usage: node scripts/try-recordings.mjs <folder|files...> [--reset] [--url http://localhost:3000]');
  process.exit(2);
}

const files = inputs.flatMap((p) => (statSync(p).isDirectory()
  ? readdirSync(p).filter((f) => AUDIO.has(extname(f).toLowerCase())).sort().map((f) => join(p, f))
  : [p]));

const has = (cmd) => { try { execFileSync('which', [cmd], { stdio: 'ignore' }); return true; } catch { return false; } };
const work = mkdtempSync(join(tmpdir(), 'dh-rec-'));

function toWav(file, i) {
  const out = join(work, `${i}.wav`);
  if (has('ffmpeg')) execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-ac', '1', '-ar', '16000', '-sample_fmt', 's16', out]);
  else if (has('afconvert')) execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', file, out]);
  else throw new Error('install ffmpeg to convert recordings');
  return readFileSync(out);
}

async function post(path, body, type) {
  const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': type }, body });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

try {
  const status = await (await fetch(`${base}/api/status`)).json();
  console.log(`App at ${base}: Sarvam ${status.stt.sarvam}, OpenAI ${status.stt.openai}, demo date ${status.today}`);
  if (reset) await post('/api/demo/reset', '{}', 'application/json');
  const rows = [];
  for (const [i, file] of files.entries()) {
    const name = basename(file);
    let wav;
    try {
      wav = toWav(file, i);
    } catch (err) {
      console.log(`\n${name}\n  could not convert: ${err.message}`);
      continue;
    }
    const t0 = Date.now();
    const stt = await post('/api/stt', wav, 'audio/wav');
    if (stt.status !== 200) {
      console.log(`\n${name}\n  speech-to-text failed (HTTP ${stt.status}): ${JSON.stringify(stt.data)}`);
      if (stt.status === 503) console.log('  No server key is set. Start the app with a .env file holding SARVAM_API_KEY or OPENAI_API_KEY.');
      rows.push({ name, heard: '', reply: `STT HTTP ${stt.status}` });
      continue;
    }
    const sttMs = Date.now() - t0;
    const u = await post('/api/utterance', JSON.stringify({ text: stt.data.text, source: 'voice' }), 'application/json');
    const p = u.data.parse;
    const fell = stt.data.tried?.length ? ` after ${stt.data.tried.map((t) => `${t.provider} ${t.error}`).join(', ')}` : '';
    console.log(`\n${name}`);
    console.log(`  heard (${stt.data.provider}${fell}, ${sttMs} ms): ${stt.data.text}`);
    console.log(`  reply: ${u.data.reply?.roman}`);
    if (p) {
      console.log(`  parse: ${p.intent}${p.mode ? `/${p.mode}` : ''} home=${p.home ?? '-'} liters=${p.liters ?? '-'} `
        + `${p.from ?? ''}${p.to !== undefined && p.from ? `..${p.to ?? 'open'}` : ''} asks=${p.needs ?? '-'} problem=${p.problem ?? '-'}`);
    }
    if (u.data.note) console.log(`  note: ${u.data.note}`);
    rows.push({ name, heard: stt.data.text, reply: u.data.reply?.roman ?? '' });
  }
  console.log(`\n${rows.length} recording(s) done. Check each reply against what was said; add misheard phrases to test/fixtures/phrases.jsonl.`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
