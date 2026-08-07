// server.js — API + servidor de arquivos estáticos do Amies Studio Beauty
require('dotenv').config();
const express = require('express');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { pool, initDB } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const isProduction = process.env.NODE_ENV === 'production';
const JWT_SECRET = process.env.JWT_SECRET;

// --- Trava de segurança: em produção é obrigatório configurar uma chave própria ---
if (!JWT_SECRET) {
    if (isProduction) {
        console.error('ERRO FATAL: defina a variável de ambiente JWT_SECRET antes de publicar em produção.');
        process.exit(1);
    } else {
        console.warn('Aviso: JWT_SECRET não definida. Usando uma chave temporária apenas para desenvolvimento local.');
    }
}
const effectiveJwtSecret = JWT_SECRET || 'chave_temporaria_apenas_para_desenvolvimento_local';

// Necessário no Render (e em qualquer host atrás de proxy reverso) para o rate-limit
// identificar o IP real do visitante corretamente.
app.set('trust proxy', 1);

// Cabeçalhos de segurança HTTP (proteção contra clickjacking, sniffing de MIME, etc.)
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            styleSrc: ["'self'", "https://fonts.googleapis.com", "'unsafe-inline'"],
            fontSrc: ["'self'", "https://fonts.gstatic.com"],
            imgSrc: ["'self'", "data:"],
            scriptSrc: ["'self'"],
            connectSrc: ["'self'"]
        }
    }
}));

app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Limita tentativas de login/cadastro para dificultar ataques de força bruta
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutos
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Muitas tentativas. Aguarde alguns minutos antes de tentar novamente.' }
});
app.use('/api/auth/', authLimiter);

// Limite geral, mais permissivo, para o restante da API
const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false
});
app.use('/api/', apiLimiter);

// --- Guarda em memória dos cadastros pendentes de verificação SMS ---
// (simulação: em produção real, integre um provedor de SMS como Twilio/Zenvia)
const pendingSignups = new Map(); // phone -> { name, phone, passwordHash, code, expiresAt }

function cleanPhone(str) {
    return (str || '').replace(/\D/g, '');
}

function generateUserId() {
    return 'user_' + Math.random().toString(36).slice(2, 11);
}

function signToken(user) {
    return jwt.sign({ id: user.id, role: user.role }, effectiveJwtSecret, { expiresIn: '7d' });
}

function authMiddleware(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Não autenticado.' });
    try {
        req.auth = jwt.verify(token, effectiveJwtSecret);
        next();
    } catch {
        return res.status(401).json({ error: 'Sessão inválida ou expirada.' });
    }
}

function adminOnly(req, res, next) {
    if (req.auth.role !== 'master') return res.status(403).json({ error: 'Acesso restrito ao administrador.' });
    next();
}

function serializeUser(row) {
    return {
        id: row.id,
        name: row.name,
        phone: row.phone,
        role: row.role,
        points: row.points,
        cashback: Number(row.cashback)
    };
}

async function getUserHistory(userId) {
    const { rows } = await pool.query(
        `SELECT date, procedure, value, cashback, points_added AS "pointsAdded", text_points AS "textPoints"
         FROM history WHERE user_id = $1 ORDER BY date ASC, id ASC`,
        [userId]
    );
    return rows.map(r => ({ ...r, value: Number(r.value), cashback: Number(r.cashback) }));
}

// ==========================================================================
// AUTENTICAÇÃO
// ==========================================================================

app.post('/api/auth/login', async (req, res) => {
    const { phone, password } = req.body;
    const phoneClean = cleanPhone(phone);
    if (!phoneClean || !password) return res.status(400).json({ error: 'Telefone e senha são obrigatórios.' });

    const { rows } = await pool.query('SELECT * FROM users WHERE phone = $1', [phoneClean]);
    const user = rows[0];
    if (!user) return res.status(401).json({ error: 'Telefone ou senha inválidos!' });

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(401).json({ error: 'Telefone ou senha inválidos!' });

    const token = signToken(user);
    res.json({ token, user: serializeUser(user) });
});

// Passo 1 do cadastro: valida dados e "envia" o código SMS (simulado)
app.post('/api/auth/signup/request', async (req, res) => {
    const { name, phone, password, confirmPassword } = req.body;
    const phoneClean = cleanPhone(phone);

    if (!name || !name.trim()) return res.status(400).json({ error: 'Informe seu nome.' });
    if (phoneClean.length < 10) return res.status(400).json({ error: 'Por favor, insira um número de celular válido.' });
    if (password !== confirmPassword) return res.status(400).json({ error: 'As senhas digitadas não coincidem!' });

    const hasLetters = /[a-zA-Z]/.test(password);
    const hasNumbers = /[0-9]/.test(password);
    const hasSpecial = /[^a-zA-Z0-9]/.test(password);
    if (!(password.length >= 6 && hasLetters && hasNumbers && hasSpecial)) {
        return res.status(400).json({ error: 'Sua senha deve conter pelo menos 6 caracteres, com letras, números e caracteres especiais.' });
    }

    const { rows } = await pool.query('SELECT id FROM users WHERE phone = $1', [phoneClean]);
    if (rows.length > 0) return res.status(400).json({ error: 'Este número de telefone já está cadastrado no sistema!' });

    const code = Math.floor(1000 + Math.random() * 9000).toString();
    const passwordHash = await bcrypt.hash(password, 10);

    pendingSignups.set(phoneClean, {
        name: name.trim(),
        phone: phoneClean,
        passwordHash,
        code,
        expiresAt: Date.now() + 10 * 60 * 1000 // 10 minutos
    });

    // ATENÇÃO: aqui é onde entraria a integração real de envio de SMS (Twilio, Zenvia etc).
    // Por enquanto o código é devolvido na resposta para exibir na tela, simulando o SMS.
    res.json({ phone: phoneClean, simulatedCode: code });
});

// Passo 2 do cadastro: confirma o código e cria o usuário
app.post('/api/auth/signup/verify', async (req, res) => {
    const { phone, code } = req.body;
    const phoneClean = cleanPhone(phone);
    const pending = pendingSignups.get(phoneClean);

    if (!pending) return res.status(400).json({ error: 'Cadastro não encontrado ou expirado. Tente novamente.' });
    if (Date.now() > pending.expiresAt) {
        pendingSignups.delete(phoneClean);
        return res.status(400).json({ error: 'Código expirado. Solicite um novo cadastro.' });
    }
    if (code !== pending.code) return res.status(400).json({ error: 'Código SMS inválido. Verifique e tente novamente.' });

    const id = generateUserId();
    await pool.query(
        `INSERT INTO users (id, name, phone, password_hash, role, points, cashback) VALUES ($1,$2,$3,$4,'client',0,0)`,
        [id, pending.name, pending.phone, pending.passwordHash]
    );
    pendingSignups.delete(phoneClean);
    res.json({ success: true });
});

// ==========================================================================
// PAINEL DO CLIENTE
// ==========================================================================

app.get('/api/client/me', authMiddleware, async (req, res) => {
    const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [req.auth.id]);
    const user = rows[0];
    if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' });
    const history = await getUserHistory(user.id);
    res.json({ ...serializeUser(user), history });
});

// ==========================================================================
// PAINEL ADMINISTRATIVO
// ==========================================================================

app.get('/api/admin/clients', authMiddleware, adminOnly, async (req, res) => {
    const search = (req.query.search || '').toLowerCase().trim();
    const { rows } = await pool.query(`SELECT * FROM users WHERE role = 'client' ORDER BY name ASC`);

    const filtered = rows.filter(c => {
        if (!search) return true;
        const nameMatches = c.name.toLowerCase().includes(search);
        const phoneMatches = cleanPhone(c.phone).includes(cleanPhone(search));
        return nameMatches || phoneMatches;
    });

    const totalPoints = rows.reduce((acc, c) => acc + c.points, 0);
    const totalCashback = rows.reduce((acc, c) => acc + Number(c.cashback), 0);

    res.json({
        stats: { totalClients: rows.length, totalPoints, totalCashback },
        clients: filtered.map(serializeUser)
    });
});

app.post('/api/admin/clients', authMiddleware, adminOnly, async (req, res) => {
    const { name, phone, password } = req.body;
    const phoneClean = cleanPhone(phone);
    if (!name || !name.trim()) return res.status(400).json({ error: 'Nome é obrigatório.' });
    if (phoneClean.length < 10) return res.status(400).json({ error: 'Telefone inválido!' });

    const { rows } = await pool.query('SELECT id FROM users WHERE phone = $1', [phoneClean]);
    if (rows.length > 0) return res.status(400).json({ error: 'Telefone já cadastrado!' });

    const id = generateUserId();
    const hash = await bcrypt.hash(password || Math.random().toString(36).slice(2, 10), 10);
    await pool.query(
        `INSERT INTO users (id, name, phone, password_hash, role, points, cashback) VALUES ($1,$2,$3,$4,'client',0,0)`,
        [id, name.trim(), phoneClean, hash]
    );
    res.json({ success: true, id });
});

app.put('/api/admin/clients/:id', authMiddleware, adminOnly, async (req, res) => {
    const { id } = req.params;
    const { name, phone, points, cashback } = req.body;
    const phoneClean = cleanPhone(phone);

    if (points < 0 || points > 10) return res.status(400).json({ error: 'Os pontos do cartão fidelidade devem estar entre 0 e 10.' });

    const { rows: dupRows } = await pool.query('SELECT id FROM users WHERE phone = $1 AND id != $2', [phoneClean, id]);
    if (dupRows.length > 0) return res.status(400).json({ error: 'Este telefone já está cadastrado em outro usuário!' });

    const { rowCount } = await pool.query(
        `UPDATE users SET name=$1, phone=$2, points=$3, cashback=$4 WHERE id=$5 AND role='client'`,
        [name.trim(), phoneClean, points, cashback, id]
    );
    if (rowCount === 0) return res.status(404).json({ error: 'Cliente não encontrado.' });
    res.json({ success: true });
});

app.delete('/api/admin/clients/:id', authMiddleware, adminOnly, async (req, res) => {
    const { rowCount } = await pool.query(`DELETE FROM users WHERE id=$1 AND role='client'`, [req.params.id]);
    if (rowCount === 0) return res.status(404).json({ error: 'Cliente não encontrado.' });
    res.json({ success: true });
});

app.post('/api/admin/clients/:id/launch', authMiddleware, adminOnly, async (req, res) => {
    const { id } = req.params;
    const { procedure, value, cashbackRatio, addPoint, redeemBonus } = req.body;

    const { rows } = await pool.query(`SELECT * FROM users WHERE id=$1 AND role='client'`, [id]);
    const client = rows[0];
    if (!client) return res.status(404).json({ error: 'Cliente não encontrado.' });

    let currentPoints = client.points || 0;
    let pointsAdded = 0;
    let textPoints = '';

    if (redeemBonus) {
        currentPoints -= 10;
        if (currentPoints < 0) currentPoints = 0;
        textPoints = '🎁 Resgate Bônus';
    }
    if (addPoint) {
        currentPoints += 1;
        if (currentPoints > 10) currentPoints = 10;
        pointsAdded = 1;
        if (!textPoints) textPoints = '+1 Ponto';
    }

    const numericValue = parseFloat(value);
    const cashbackEarned = numericValue * (parseInt(cashbackRatio, 10) / 100);
    const newCashback = Number(client.cashback) + cashbackEarned;

    await pool.query('BEGIN');
    try {
        await pool.query('UPDATE users SET points=$1, cashback=$2 WHERE id=$3', [currentPoints, newCashback, id]);
        await pool.query(
            `INSERT INTO history (user_id, date, procedure, value, cashback, points_added, text_points)
             VALUES ($1, CURRENT_DATE, $2, $3, $4, $5, $6)`,
            [id, procedure, numericValue, cashbackEarned, pointsAdded, textPoints || 'Sem Ponto']
        );
        await pool.query('COMMIT');
    } catch (err) {
        await pool.query('ROLLBACK');
        throw err;
    }

    res.json({ success: true, cashbackEarned, clientName: client.name });
});

// Qualquer outra rota devolve o front-end (SPA)
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

initDB()
    .then(() => {
        app.listen(PORT, () => console.log(`Amies Studio Beauty rodando na porta ${PORT}`));
    })
    .catch(err => {
        console.error('Erro ao inicializar o banco de dados:', err);
        process.exit(1);
    });
