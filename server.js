require('dotenv').config();
const path = require('path');
const express = require('express');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '2mb' }));

// Neon Postgres connection pool
const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false }
    })
  : null;

async function ensureWishesTable() {
  if (!pool) {
    console.warn('DATABASE_URL is not set. API routes will return 503 until configured.');
    return;
  }
  await pool.query(`
    CREATE TABLE IF NOT EXISTS wishes (
      id SERIAL PRIMARY KEY,
      author VARCHAR(60) NOT NULL,
      message VARCHAR(300) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS memories (
      id SERIAL PRIMARY KEY,
      title VARCHAR(80) NOT NULL,
      year_label VARCHAR(40) NOT NULL,
      caption VARCHAR(240) NOT NULL,
      image_data TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  console.log('Connected to Neon Postgres — wishes & memories tables ready.');
}

// Health check for Render
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, database: Boolean(pool) });
});

// Get all saved family wishes
app.get('/api/wishes', async (_req, res) => {
  if (!pool) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  try {
    const result = await pool.query(
      'SELECT id, author, message, created_at FROM wishes ORDER BY created_at ASC, id ASC'
    );
    res.json(result.rows);
  } catch (err) {
    console.error('Error fetching wishes:', err);
    res.status(500).json({ error: 'Failed to load wishes' });
  }
});

// Save a new family wish
app.post('/api/wishes', async (req, res) => {
  if (!pool) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const author = String(req.body?.author || '').trim().slice(0, 60);
  const message = String(req.body?.message || '').trim().slice(0, 300);

  if (!author || !message) {
    return res.status(400).json({ error: 'Author and message are required.' });
  }

  try {
    const result = await pool.query(
      'INSERT INTO wishes (author, message) VALUES ($1, $2) RETURNING id, author, message, created_at',
      [author, message]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('Error saving wish:', err);
    res.status(500).json({ error: 'Failed to save wish' });
  }
});

// Delete a saved wish (protected by admin code, defaults to 12161983)
app.delete('/api/wishes/:id', async (req, res) => {
  if (!pool) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const expectedCode = process.env.ADMIN_CODE || '12161983';
  const providedCode = String(req.headers['x-admin-code'] || '').trim();
  if (providedCode !== expectedCode) {
    return res.status(401).json({ error: 'Invalid passcode.' });
  }

  const wishId = Number(req.params.id);
  if (!Number.isInteger(wishId) || wishId <= 0) {
    return res.status(400).json({ error: 'Invalid wish ID.' });
  }

  try {
    const result = await pool.query('DELETE FROM wishes WHERE id = $1 RETURNING id', [wishId]);
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Wish not found.' });
    }
    res.json({ deleted: true, id: wishId });
  } catch (err) {
    console.error('Error deleting wish:', err);
    res.status(500).json({ error: 'Failed to delete wish' });
  }
});

// Get all guest-uploaded photo memories
app.get('/api/memories', async (_req, res) => {
  if (!pool) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  try {
    const result = await pool.query(
      'SELECT id, title, year_label, caption, image_data, created_at FROM memories ORDER BY created_at DESC, id DESC'
    );
    res.json(result.rows);
  } catch (err) {
    console.error('Error fetching memories:', err);
    res.status(500).json({ error: 'Failed to load memories' });
  }
});

// Save a new guest-uploaded photo memory
app.post('/api/memories', async (req, res) => {
  if (!pool) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const title = String(req.body?.title || '').trim().slice(0, 80);
  const yearLabel = String(req.body?.year_label || 'Guest Memory').trim().slice(0, 40) || 'Guest Memory';
  const caption = String(req.body?.caption || title).trim().slice(0, 240);
  const imageData = String(req.body?.image_data || '').trim();

  if (!title || !imageData.startsWith('data:image/') || imageData.length > 1500000) {
    return res.status(400).json({ error: 'Valid title and compressed image are required.' });
  }

  try {
    const result = await pool.query(
      'INSERT INTO memories (title, year_label, caption, image_data) VALUES ($1, $2, $3, $4) RETURNING id, title, year_label, caption, image_data, created_at',
      [title, yearLabel, caption, imageData]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('Error saving memory:', err);
    res.status(500).json({ error: 'Failed to save memory' });
  }
});

// Delete a guest-uploaded memory (protected by admin code, defaults to 12161983)
app.delete('/api/memories/:id', async (req, res) => {
  if (!pool) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const expectedCode = process.env.ADMIN_CODE || '12161983';
  const providedCode = String(req.headers['x-admin-code'] || '').trim();
  if (providedCode !== expectedCode) {
    return res.status(401).json({ error: 'Invalid passcode.' });
  }

  const memId = Number(req.params.id);
  if (!Number.isInteger(memId) || memId <= 0) {
    return res.status(400).json({ error: 'Invalid memory ID.' });
  }

  try {
    const result = await pool.query('DELETE FROM memories WHERE id = $1 RETURNING id', [memId]);
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Memory not found.' });
    }
    res.json({ deleted: true, id: memId });
  } catch (err) {
    console.error('Error deleting memory:', err);
    res.status(500).json({ error: 'Failed to delete memory' });
  }
});

// Serve static assets only (avoid exposing server files or .env)
app.use('/images', express.static(path.join(__dirname, 'images')));
app.use('/audio', express.static(path.join(__dirname, 'audio')));
app.use('/video', express.static(path.join(__dirname, 'video')));

app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

ensureWishesTable()
  .catch((err) => console.error('Failed to initialize Neon table:', err))
  .finally(() => {
    app.listen(PORT, () => {
      console.log(`Anniversary site running on http://localhost:${PORT}`);
    });
  });
