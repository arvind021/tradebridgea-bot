const express = require('express');
const cors    = require('cors');
const XLSX    = require('xlsx');
const multer  = require('multer');

const app    = express();
const upload = multer({ storage: multer.memoryStorage() });
const PORT   = process.env.PORT || 3000;

app.use(cors({ origin: '*' }));
app.options('*', cors());
app.use(express.json());

const sleep = ms => new Promise(r => setTimeout(r, ms));

// AiSensy API Endpoint
const AISENSY_ENDPOINT = 'https://backend.aisensy.com/campaign/t1/api/v2';

async function sendAiSensyMessage({ apiKey, campaignName, destination, userName, templateParams = [] }) {
  const body = { apiKey, campaignName, destination, userName, source: 'Trade Bridge Bot', templateParams };
  const res  = await fetch(AISENSY_ENDPOINT, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(body),
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) throw new Error(data?.message || data?.raw || `HTTP ${res.status}`);
  return data;
}

app.get('/', (req, res) => res.json({ status: '✅ Trade Bridge — AiSensy Server Ready', ok: true }));

app.post('/send', upload.single('file'), async (req, res) => {
  const { apiKey, campaignName, countryCode = '91' } = req.body;
  if (!apiKey)       return res.status(400).json({ error: '⚠️ AiSensy API Key nahi diya!' });
  if (!campaignName) return res.status(400).json({ error: '⚠️ Campaign Name nahi diya!' });
  if (!req.file)     return res.status(400).json({ error: '⚠️ Excel file nahi mili!' });

  try {
    const wb   = XLSX.read(req.file.buffer, { type: 'buffer', cellDates: true });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
    console.log(`📋 ${rows.length} customers`);
    const results = [];

    for (let i = 0; i < rows.length; i++) {
      const row   = rows[i];
      const name  = String(row['Organization'] || row['Name'] || `Customer ${i + 1}`);
      const phone = String(row['Contact'] || row['Phone'] || '').replace(/\D/g, '');

      if (!phone || phone.length < 8) {
        results.push({ name, status: 'skipped', reason: 'Phone number nahi mila' });
        continue;
      }

      const destination   = phone.startsWith(countryCode) ? `+${phone}` : `+${countryCode}${phone}`;
      const templateParams = [
        String(row['Organization']   || name),
        String(row['Invoice ID']     || 'N/A'),
        String(row['Product']        || 'N/A'),
        String(row['Quantity']       || 'N/A'),
        String(row['Transport Name'] || 'N/A'),
        formatDate(row['Delivery Date'] || ''),
      ];

      console.log(`📤 [${i+1}/${rows.length}] ${name} → ${destination}`);
      try {
        await sendAiSensyMessage({ apiKey, campaignName, destination, userName: name, templateParams });
        results.push({ name, phone: destination, status: 'sent' });
        console.log(`✅ Sent!`);
      } catch (err) {
        results.push({ name, phone: destination, status: 'failed', error: err.message });
        console.log(`❌ Failed: ${err.message}`);
      }
      if (i < rows.length - 1) await sleep(Math.floor(Math.random() * 1500) + 1500);
    }

    const sent    = results.filter(r => r.status === 'sent').length;
    const failed  = results.filter(r => r.status === 'failed').length;
    const skipped = results.filter(r => r.status === 'skipped').length;
    res.json({ results, summary: { total: rows.length, sent, failed, skipped } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function formatDate(val) {
  if (!val) return 'N/A';
  if (val instanceof Date) return val.toLocaleDateString('en-IN', { day:'2-digit', month:'short', year:'numeric' });
  return String(val);
}

app.listen(PORT, () => console.log(`🚀 Trade Bridge — AiSensy Server port ${PORT} par ready!`));
