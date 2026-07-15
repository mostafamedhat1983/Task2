const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');

const app = express();

app.use(cors({
  origin: 'http://localhost'
}));

app.use(express.json());

const dbConfig = {
  host: process.env.DB_HOST || 'db',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || 'rootpass',
  database: process.env.DB_NAME || 'tasksdb'
};

let db;

async function waitForDb(retries = 20, delay = 3000) {
  for (let i = 1; i <= retries; i++) {
    try {
      db = await mysql.createConnection(dbConfig);
      console.log('Database is ready');
      return;
    } catch (err) {
      console.log(`DB not ready yet (${i}/${retries}): ${err.message}`);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }

  throw new Error('Database connection failed after retries');
}

app.get('/', (req, res) => {
  res.send('Backend is running');
});

app.get('/api/tasks', async (req, res) => {
  try {
    const [rows] = await db.execute('SELECT * FROM tasks ORDER BY id DESC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/tasks', async (req, res) => {
  try {
    const { title } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ error: 'Title is required' });
    }

    const [result] = await db.execute(
      'INSERT INTO tasks (title) VALUES (?)',
      [title]
    );

    const [rows] = await db.execute(
      'SELECT * FROM tasks WHERE id = ?',
      [result.insertId]
    );

    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/tasks/:id', async (req, res) => {
  try {
    await db.execute('DELETE FROM tasks WHERE id = ?', [req.params.id]);
    res.json({ message: 'Task deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

waitForDb()
  .then(() => {
    app.listen(3000, '0.0.0.0', () => {
      console.log('Backend listening on port 3000');
    });
  })
  .catch(err => {
    console.error('Failed to start backend:', err.message);
    process.exit(1);
  });