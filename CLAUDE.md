# Working on the Hiccup scheduler

- **Keep the manager guide's screenshots current.** After any change to how the app looks or what it shows (layout, labels, hours, shifts, staffing, styling), run `npm run guide`. It builds the app, retakes every screenshot in `docs/guide/img/` with made-up staff and re-renders `docs/manager-guide.pdf`. Commit the updated images and PDF in the same pull request, and update the guide's text in `docs/guide/guide.html` if it describes what changed.
- Never commit real staff names or semester files to this repository. Screenshots and tests use made-up names only. Real semester files belong in the private data repository.
- Run `npm run check` (type check, lint and tests) before opening a pull request.
