# Contributing to Point of Scale

Thanks for your interest in improving Point of Scale. This guide explains how
to report bugs, suggest features, and send a pull request.

## Ground rules

- Follow the [Code of Conduct](CODE_OF_CONDUCT.md).
- Open an issue before you start a large change, so we can agree on the
  approach first.
- Keep changes small and focused. One pull request should solve one problem.
- Do not commit secrets or personal data.

## Reporting a bug

Open an issue on GitHub and include:

1. What you did, step by step.
2. What you expected to happen.
3. What happened instead.
4. Browser and OS version.
5. Screenshots or console errors, if you have them.

For data or login bugs, remove real customer names, phone numbers, and keys.

## Suggesting a feature

Open an issue with the `enhancement` label idea in the title, and describe:

- the problem you want to solve,
- who needs it,
- how you expect it to work.

Check `src/routes/roadmap.ts` first. Some features are already planned as
placeholders.

## Development setup

```bash
git clone https://github.com/lbrahimMughal/POS.git
cd POS
npm install
cp .env.local.example .env.local
# fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev
```

Use a separate Supabase project for development. Do not point your local
environment at production data.

## Making a change

1. Fork the repo and create a branch from `main`:

   ```bash
   git checkout -b fix/short-description
   ```

2. Make your change. Match the existing code style:
   - TypeScript with function components and hooks.
   - Feature code goes in `src/features/<feature>/`.
   - Shared helpers go in `src/lib/`.
   - Use Tailwind classes and existing theme values.
3. If you change the database schema, add a new file in
   `supabase/migrations/` with a timestamp prefix. Do not edit migrations that
   are already applied.
4. Run the checks:

   ```bash
   npm run build
   npm run lint
   npx playwright test
   ```

   `npm run lint` may report existing errors in files you did not touch. Make
   sure your changed files add no new errors.

5. Commit with a clear message. We use short imperative subjects, and
   Conventional Commits prefixes are welcome:

   ```text
   fix(transfers): handle missing destination location
   feat(returns): add partial refund reason
   docs: update setup steps
   ```

6. Push your branch and open a pull request against `main`.

## Pull request checklist

- [ ] The change is focused and the description says why it is needed.
- [ ] `npm run build` passes.
- [ ] No new lint errors in changed files.
- [ ] New or changed behavior is tested. Add or update Playwright specs in
      `e2e/` when the change affects a user flow.
- [ ] Database changes are in a new migration file and include RLS checks.
- [ ] No secrets, keys, `.env.local`, or real customer data are included.
- [ ] Screenshots are attached for UI changes.

## Database changes

- All schema, policy, and RPC changes must be in `supabase/migrations/`.
- Test migrations on a fresh database with `supabase db reset`.
- Sales, refunds, holds, and stock movements must keep the stock ledger and
  order totals consistent. Use the existing RPC functions as a reference.
- Add a short verification note in `docs/verification/` when you change a
  transaction flow.

## Code review

A maintainer will review your pull request. Review comments are about the
code, not the person. Please respond to comments or push updates within the
same branch. A pull request needs at least one approval before merge.

## Security issues

Do not open a public issue for security problems. See [SECURITY.md](SECURITY.md).

## License

By contributing, you agree that your contributions are licensed under the
Apache License 2.0. See [LICENSE](LICENSE).
