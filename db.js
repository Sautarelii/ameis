// db.js — Conexão com PostgreSQL e criação automática das tabelas
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

if (!process.env.DATABASE_URL) {
    console.error('ERRO: variável de ambiente DATABASE_URL não definida. Configure a connection string do PostgreSQL.');
}

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_URL && process.env.DATABASE_URL.includes('localhost')
        ? false
        : { rejectUnauthorized: false }
});

async function initDB() {
    // Tabela de usuários (clientes + administrador)
    await pool.query(`
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            phone TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'client',
            points INTEGER NOT NULL DEFAULT 0,
            cashback NUMERIC(10,2) NOT NULL DEFAULT 0,
            created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );
    `);

    // Tabela de histórico de procedimentos
    await pool.query(`
        CREATE TABLE IF NOT EXISTS history (
            id SERIAL PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            date DATE NOT NULL,
            procedure TEXT NOT NULL,
            value NUMERIC(10,2) NOT NULL,
            cashback NUMERIC(10,2) NOT NULL,
            points_added INTEGER NOT NULL DEFAULT 0,
            text_points TEXT,
            created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );
    `);

    // Cria o administrador mestre na primeira execução, se ainda não existir
    const { rows } = await pool.query(`SELECT id FROM users WHERE role = 'master' LIMIT 1`);
    if (rows.length === 0) {
        const adminPhone = process.env.ADMIN_PHONE || '11979691173';
        const adminPassword = process.env.ADMIN_PASSWORD;

        if (!adminPassword) {
            if (process.env.NODE_ENV === 'production') {
                console.error('ERRO FATAL: defina ADMIN_PASSWORD antes de publicar em produção (não use a senha padrão de desenvolvimento).');
                process.exit(1);
            }
            console.warn('Aviso: ADMIN_PASSWORD não definida. Usando senha padrão apenas para desenvolvimento local — NÃO use isso em produção.');
        }

        const finalPassword = adminPassword || 'amiesestudio';
        const hash = await bcrypt.hash(finalPassword, 10);
        await pool.query(
            `INSERT INTO users (id, name, phone, password_hash, role) VALUES ($1,$2,$3,$4,'master')`,
            ['admin_mestre', 'Administrador Amies', adminPhone, hash]
        );
        if (adminPassword) {
            console.log(`Administrador criado com sucesso (telefone: ${adminPhone}).`);
        } else {
            console.log(`Administrador criado. Telefone: ${adminPhone} | Senha temporária: ${finalPassword} — troque via ADMIN_PASSWORD.`);
        }
    }
}

module.exports = { pool, initDB };
