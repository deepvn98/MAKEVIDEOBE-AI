
const express = require('express');
const cors = require('cors');
// Note: Node.js 18+ has built-in fetch. If using older Node, install 'node-fetch'
// const fetch = require('node-fetch'); 

const app = express();
const PORT = 3001;

// Enable CORS for frontend requests
app.use(cors());

// Parse JSON bodies
app.use(express.json());

const LABS_API_URL = 'https://labs.google/fx/api/video/generate';

app.post('/api/generate-video', async (req, res) => {
  try {
    // Extract headers sent from the frontend
    const authHeader = req.headers['authorization'];
    const sessionHeader = req.headers['x-goog-session'];
    
    // Check if headers exist
    if (!authHeader || !sessionHeader) {
      return res.status(401).json({ error: 'Missing Authentication Tokens' });
    }

    // Forward the request to Google Labs
    const response = await fetch(LABS_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': authHeader,
        'X-Goog-Session': sessionHeader
      },
      body: JSON.stringify(req.body)
    });

    // Parse the response from Google Labs
    // We try to parse as JSON, but handle cases where it might be text
    const contentType = response.headers.get("content-type");
    let data;
    if (contentType && contentType.indexOf("application/json") !== -1) {
      data = await response.json();
    } else {
      data = await response.text();
    }

    // Return the exact status code and data from Labs to the frontend
    // This allows the frontend to handle 400, 401, 429 errors correctly
    res.status(response.status).send(data);

  } catch (error) {
    console.error('Proxy Error:', error);
    res.status(500).json({ error: 'Internal Server Error', details: error.message });
  }
});

app.listen(PORT, () => {
  console.log(`MakeVideo AI Backend is running on http://localhost:${PORT}`);
  console.log(`Proxying requests to ${LABS_API_URL}`);
});
