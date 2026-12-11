# Campus Drive

A web app for one college visit: register students, then take them through group discussion, L1, L2, the managerial discussion, and HR. A student appears in the next round only after clearing the current one.

## Run

```bash
npm install
npm run dev
```

Open http://localhost:5173. The first team password is `campus`. Change it after signing in.

Students register from the link on the Onboarding tab. Phones on the same network can use the laptop address shown there. They can check their round at http://localhost:5173/status.

```bash
npm test
```

## Production

Pushes to `main` deploy to **https://campus.sanviitechmet.com** on the Sanvii Hostinger VPS. See [docs/deployment.md](docs/deployment.md).
