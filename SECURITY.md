# Security Policy

## Supported versions

Only the latest commit on `main` gets security fixes.

## Reporting a vulnerability

Do not report security problems in a public issue.

Use the repository's **Security → Report a vulnerability** button (GitHub
private vulnerability reporting):

<https://github.com/lbrahimMughal/POS/security/advisories/new>

Include:

- what the problem is and where it is,
- how to reproduce it,
- the possible impact,
- a suggested fix, if you have one.

Please do not access or change other people's data while you test. Use your
own test Supabase project.

We will reply as soon as we can, and we will keep you updated on the fix. We
will credit you in the advisory unless you ask us not to.

## Out of scope

- Reports that need a leaked secret that was already public.
- Findings in the temporary demo access policies that are already documented
  in `docs/verification/`.
- Missing hardening suggestions with no concrete attack path.
