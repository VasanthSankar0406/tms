// Finding F11: driver photo uploads had no size, count or type limit, and the stored file was
// sent back as JPEG whatever it was. The internship letter upload trusted the type the browser
// claimed. Now one shared upload helper (uploads.js) limits size and count, and checks the
// file's first bytes: photos must really be JPEG or PNG; letters PDF, JPEG, PNG or WEBP.
// Invented data only; nothing is written to disk.
'use strict';
const request = require('supertest');
const { loadApp } = require('./helpers/app');
const { fakePool } = require('./helpers/fakePool');
const { issueToken } = require('../authToken');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });

const adminToken = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)]);
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(200, 32)]);
const HTML = Buffer.from('<html><script>alert(1)</script></html>');

let inserted;
function useDatabase(rows = []) {
    inserted = [];
    const { pool } = fakePool((sql, params) => {
        if (/^\s*(INSERT INTO driver|UPDATE driver)/.test(sql)) { inserted.push(params); return [{ affectedRows: 1, insertId: 1 }]; }
        if (/FROM driver/.test(sql)) return [rows];
        return [[]];
    });
    app.locals.connection = pool;
}

const FIELDS = {
    vehicleid: 'TEST-BUS-01', staffcode: 'TEST-D01', staffname: 'Test Driver One', doorno: '1', streetname: 'Test Street',
    city: 'Test City', pincode: '600000', state: 'Test State', mobileno: '9000000001', driver_type: 'permanent'
};
const PHOTO_ROUTES = [
    ['POST', '/addDriver'],
    ['PUT', '/updateDriver/TEST-D01'],
    ['PUT', '/api/driver/TEST-BUS-01']
];
const send = (method, path, attach) => {
    let r = request(app)[method.toLowerCase()](path).set('Authorization', `Bearer ${adminToken}`);
    for (const [k, v] of Object.entries(FIELDS)) r = r.field(k, v);
    return attach(r);
};

describe.each(PHOTO_ROUTES)('%s %s', (method, path) => {
    test('a real JPEG or PNG photo is accepted', async () => {
        useDatabase([{ staffcode: 'TEST-D01', vehicleid: 'TEST-BUS-01' }]);
        for (const photo of [JPEG, PNG]) {
            const res = await send(method, path, (r) => r.attach('photo', photo, { filename: 'p.jpg', contentType: 'image/jpeg' }));
            expect(res.body.code).not.toBe('UPLOAD_REFUSED');
            expect(res.status).toBeLessThan(400);
        }
        expect(inserted.length).toBe(2);
    });

    test('a file that only claims to be a photo is refused, and nothing is saved', async () => {
        useDatabase([{ staffcode: 'TEST-D01', vehicleid: 'TEST-BUS-01' }]);
        for (const fake of [HTML, PDF]) {
            const res = await send(method, path, (r) => r.attach('photo', fake, { filename: 'p.jpg', contentType: 'image/jpeg' }));
            expect(res.status).toBe(400);
            expect(res.body.code).toBe('UPLOAD_REFUSED');
        }
        expect(inserted).toEqual([]);
    });

    test('a photo over 5 MB is refused', async () => {
        useDatabase();
        const big = Buffer.concat([JPEG, Buffer.alloc(5 * 1024 * 1024, 1)]);
        const res = await send(method, path, (r) => r.attach('photo', big, { filename: 'p.jpg', contentType: 'image/jpeg' }));
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('UPLOAD_REFUSED');
        expect(res.body.message).toMatch(/5 MB/);
        expect(inserted).toEqual([]);
    });

    test('more than one file, or a file in another field, is refused', async () => {
        useDatabase();
        const two = await send(method, path, (r) => r.attach('photo', JPEG, 'a.jpg').attach('photo', JPEG, 'b.jpg'));
        expect(two.status).toBe(400);
        expect(two.body.code).toBe('UPLOAD_REFUSED');
        const other = await send(method, path, (r) => r.attach('photo', JPEG, 'a.jpg').attach('extra', JPEG, 'b.jpg'));
        expect(other.status).toBe(400);
        expect(other.body.code).toBe('UPLOAD_REFUSED');
        expect(inserted).toEqual([]);
    });
});

test('the driver list sends each photo back with its real type', async () => {
    useDatabase([{ staffcode: 'TEST-D01', photo: PNG }, { staffcode: 'TEST-D02', photo: JPEG }, { staffcode: 'TEST-D03', photo: HTML }]);
    const res = await request(app).get('/getdrivers').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const list = res.body.drivers || res.body.data || res.body;
    const byCode = Object.fromEntries(list.map((d) => [d.staffcode, d.imageUrl]));
    expect(byCode['TEST-D01']).toMatch(/^data:image\/png;base64,/);
    expect(byCode['TEST-D02']).toMatch(/^data:image\/jpeg;base64,/);
    expect(byCode['TEST-D03']).toBeNull();
});

describe('POST /api/internships letter', () => {
    const post = (file, contentType) => request(app).post('/api/internships').set('Authorization', `Bearer ${adminToken}`)
        .field('data', JSON.stringify({})).attach('letter', file, { filename: 'letter.pdf', contentType });

    test('a real PDF passes the upload check (the form check then runs)', async () => {
        useDatabase();
        const res = await post(PDF, 'application/pdf');
        expect(res.body.code).not.toBe('UPLOAD_REFUSED');
    });

    test('a file that only claims to be a PDF is refused', async () => {
        useDatabase();
        const res = await post(HTML, 'application/pdf');
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('UPLOAD_REFUSED');
    });
});
