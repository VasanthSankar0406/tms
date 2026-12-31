// Finding F39: the frontend container build copied the whole project, including both .env
// files (nothing in .dockerignore left them out), into its build stage, and the served image
// included source maps that publish the full frontend source. Now the build context leaves
// out every .env file, the backend, the audit notes, archives and logs, and the build is made
// without source maps. (Docker is not run here: this checks the two files.)
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8').replace(/\r\n/g, '\n');

// Docker's .dockerignore rules: one pattern per line, relative to the build folder; `*` stays
// within one folder, `**` crosses folders, and `**/` also matches no folder at all (so
// `**/.env` covers the top-level .env too); a matched folder excludes everything in it; a
// line starting with `!` brings a path back.
function ignoredByDocker(patterns, file) {
    const glob = (part) => part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]');
    const toRegex = (p) => new RegExp('^' + p.replace(/^\/+|\/+$/g, '').split('**/')
        .map((piece) => piece.split('**').map(glob).join('.*')).join('(?:.*/)?') + '$');
    const parts = file.split('/');
    const candidates = parts.map((_, i) => parts.slice(0, i + 1).join('/'));
    let ignored = false;
    for (const line of patterns) {
        const negate = line.startsWith('!');
        const re = toRegex(negate ? line.slice(1) : line);
        if (candidates.some((c) => re.test(c))) ignored = !negate;
    }
    return ignored;
}

const patterns = read('.dockerignore').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

test.each([
    '.env', '.env.production', 'src/Backend/.env', 'src/Backend/.env.test',
    'src/Backend/server.js', 'security-audit/03-findings.md', 'project-copy.zip', 'npm-debug.log'
])('%s is not sent into the container build', (file) => {
    expect(ignoredByDocker(patterns, file)).toBe(true);
});

test.each(['package.json', 'src/index.js', 'src/Frontend/auth.js', 'public/index.html'])('%s is still sent (the frontend needs it)', (file) => {
    expect(ignoredByDocker(patterns, file)).toBe(false);
});

test('the frontend is built without source maps', () => {
    const dockerfile = read('Dockerfile');
    const noMaps = dockerfile.search(/^ENV GENERATE_SOURCEMAP=false$/m);
    const build = dockerfile.search(/^RUN npm run build$/m);
    expect(noMaps).toBeGreaterThan(-1);
    expect(build).toBeGreaterThan(noMaps);
});
