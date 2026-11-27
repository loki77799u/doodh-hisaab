import express from 'express';
import { loadConfig, publicStatus } from './config.js';

const config = loadConfig();
const app = express();

app.disable('x-powered-by');
app.use(express.static(new URL('../public/', import.meta.url).pathname));

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/api/status', (_req, res) => res.json({ ...publicStatus(config), demoDate: config.demoDate }));

app.listen(config.port, config.host, () => {
  console.log(`Doodh Hisaab is running. Open http://localhost:${config.port}`);
});
