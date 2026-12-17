# Deployment Guide — Bakso Solo Pojok Umah

## 1. Environment Variables
Buat file `.env` di root proyek:
```env
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon-key>
```

## 2. Jalankan SQL Migrations
```bash
supabase link --project-ref <project-ref>
supabase db push
```

## 3. Deploy Edge Functions
```bash
supabase secrets set BOOTSTRAP_SECRET=<strong-random-secret>
supabase functions deploy bootstrap-owner
supabase functions deploy manage-staff
```

## 4. Bootstrap Owner Pertama
Panggil endpoint `bootstrap-owner` dengan header `x-bootstrap-secret` (hanya berhasil jika belum ada Owner aktif).

## 5. Build Frontend
```bash
npm install
npm run build
```
