// Finding F12: seat-capacity and stage-count checks were read, then the insert or update was a
// separate statement with no lock, so two requests at once could both pass; a traveller refused
// for a full bus still left a new stage behind; the import created stages one by one, so a
// failed import left them; no row limit. Now each such change locks the route row(s) in a
// transaction (SELECT ... FOR UPDATE), and the import is one transaction of at most 5000 rows.
// The test database below locks route rows and undoes a transaction's writes on rollback.
'use strict';
const request = require('supertest');
const { loadApp } = require('./helpers/app');
const { fakePool } = require('./helpers/fakePool');
const { issueToken } = require('../authToken');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });
afterEach(() => jest.restoreAllMocks());

const adminA = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
const adminB = issueToken({ sub: 'admin2@example.test', role: 'admin', name: 'admin2@example.test' }).token;
const pause = () => new Promise((r) => setTimeout(r, 2));

function routeDatabase({ routes, vehicles, stages = [], travellers = [], failTravellerInsert = false }) {
    const db = { routes: routes.map((r) => ({ ...r })), vehicles, stages: stages.map((s) => ({ ...s })), travellers: travellers.map((t) => ({ ...t })) };
    const locks = new Map();
    let waiters = [];
    const undo = new Map();
    const later = (conn, fn) => { if (!undo.has(conn)) undo.set(conn, []); undo.get(conn).push(fn); };
    const lock = async (key, conn) => {
        if (conn === 'pool') return;
        while (locks.has(key) && locks.get(key) !== conn) await new Promise((r) => waiters.push(r));
        locks.set(key, conn);
    };
    const onTransaction = (conn, action) => {
        if (action === 'rollback') (undo.get(conn) || []).reverse().forEach((fn) => fn());
        if (action === 'commit' || action === 'rollback') {
            undo.delete(conn);
            for (const [k, owner] of locks) if (owner === conn) locks.delete(k);
            const w = waiters; waiters = []; w.forEach((r) => r());
        }
    };
    const capacity = (routeid) => db.vehicles.filter((v) => v.routeid === routeid).reduce((n, v) => n + v.seatcapacity, 0);
    const assigned = (routeid, except) => new Set(db.travellers.filter((t) => t.routeid === routeid && t.rollno !== except).map((t) => t.rollno)).size;
    const addTraveller = (conn, row) => {
        if (db.travellers.some((t) => t.rollno.toLowerCase() === row.rollno.toLowerCase())) throw Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY' });
        db.travellers.push(row);
        later(conn, () => { db.travellers = db.travellers.filter((t) => t !== row); });
    };
    const respond = async (sql, params, conn) => {
        const q = sql.replace(/\s+/g, ' ').trim();
        await pause();
        let m;
        if (/^INSERT INTO audit_log /.test(q)) return [{ affectedRows: 1 }];
        if ((m = /^SELECT routeid, routename(, city)? FROM route( WHERE routeid = \? LIMIT 1)?( FOR UPDATE)?$/.exec(q))) {
            const rows = m[2] ? db.routes.filter((r) => r.routeid === params[0]) : db.routes;
            if (m[3]) for (const r of rows) await lock(`route:${r.routeid}`, conn);
            return [rows.map((r) => ({ routeid: r.routeid, routename: r.routename, city: r.city }))];
        }
        if (/^SELECT stageid FROM stage WHERE routeid = \? AND LOWER\((TRIM\()?stagename\)?\) = LOWER\((TRIM\()?\?\)?\) LIMIT 1$/.test(q)) {
            return [db.stages.filter((s) => s.routeid === params[0] && s.stagename.trim().toLowerCase() === String(params[1]).trim().toLowerCase()).map((s) => ({ stageid: s.stageid }))];
        }
        if (/^SELECT routeid, stagename FROM stage( WHERE routeid = \?)?$/.test(q)) {
            return [db.stages.filter((s) => !params.length || s.routeid === params[0]).map((s) => ({ routeid: s.routeid, stagename: s.stagename }))];
        }
        if (/^INSERT INTO stage \(stageid, stagename, city, routeid, arrivaltime, departure[tT]ime, fee\) VALUES/.test(q)) {
            if (db.stages.some((s) => s.stageid === params[0])) throw Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY' });
            const row = { stageid: params[0], stagename: params[1], city: params[2], routeid: params[3] };
            db.stages.push(row);
            later(conn, () => { db.stages = db.stages.filter((s) => s !== row); });
            return [{ affectedRows: 1 }];
        }
        if (/^UPDATE route SET totalstages = COALESCE\(totalstages, 0\) \+ 1 WHERE routeid = \?$/.test(q)) {
            const r = db.routes.find((x) => x.routeid === params[0]); const before = r.totalstages;
            r.totalstages = (r.totalstages || 0) + 1; later(conn, () => { r.totalstages = before; });
            return [{ affectedRows: 1 }];
        }
        if (/^SELECT r\.totalstages, COUNT\(s\.stageid\) AS currentstages FROM route r LEFT JOIN stage s ON r\.routeid = s\.routeid( AND s\.stageid <> \?)? WHERE r\.routeid = \? GROUP BY/.test(q)) {
            const [except, routeid] = params.length === 2 ? params : [null, params[0]];
            const r = db.routes.find((x) => x.routeid === routeid);
            return [r ? [{ totalstages: r.totalstages, currentstages: db.stages.filter((s) => s.routeid === routeid && s.stageid !== except).length }] : []];
        }
        if (/^UPDATE stage SET stagename = \?, city = \?, routeid = \?, arrivaltime = \?, departuretime = \?, fee = \? WHERE stageid = \?$/.test(q)) {
            const s = db.stages.find((x) => x.stageid === params[6]);
            if (!s) return [{ affectedRows: 0 }];
            const before = { ...s }; Object.assign(s, { stagename: params[0], city: params[1], routeid: params[2] });
            later(conn, () => Object.assign(s, before));
            return [{ affectedRows: 1 }];
        }
        if (/^SELECT COALESCE\(SUM\(seatcapacity\), 0\) AS capacity FROM \(SELECT vehicleid, MAX\(seatcapacity\) AS seatcapacity FROM vehicle WHERE routeid = \? GROUP BY vehicleid\) AS unique_buses$/.test(q)) {
            return [[{ capacity: capacity(params[0]) }]];
        }
        if (/^SELECT COUNT\(DISTINCT rollno\) AS assigned FROM traveller WHERE routeid = \?( AND rollno <> \?)?$/.test(q)) {
            return [[{ assigned: assigned(params[0], params[1]) }]];
        }
        if (/^SELECT routeid, SUM\(seatcapacity\) AS capacity FROM/.test(q)) {
            return [db.routes.map((r) => ({ routeid: r.routeid, capacity: capacity(r.routeid) }))];
        }
        if (/^SELECT routeid, COUNT\(DISTINCT rollno\) AS assigned FROM traveller WHERE routeid IS NOT NULL GROUP BY routeid$/.test(q)) {
            return [db.routes.map((r) => ({ routeid: r.routeid, assigned: assigned(r.routeid) }))];
        }
        if (/^SELECT rollno, routeid FROM traveller WHERE routeid IS NOT NULL$/.test(q)) return [db.travellers.filter((t) => t.routeid).map((t) => ({ rollno: t.rollno, routeid: t.routeid }))];
        if (/^SELECT id, routeid FROM traveller WHERE rollno = \? LIMIT 1$/.test(q)) {
            return [db.travellers.filter((t) => t.rollno === params[0]).map((t) => ({ id: 1, routeid: t.routeid }))];
        }
        if (/^UPDATE traveller SET routeid = \?, stage_name = \?, point = \? WHERE rollno = \?$/.test(q)) {
            const t = db.travellers.find((x) => x.rollno === params[3]);
            if (!t) return [{ affectedRows: 0 }];
            const before = t.routeid; t.routeid = params[0]; later(conn, () => { t.routeid = before; });
            return [{ affectedRows: 1 }];
        }
        if (/^INSERT INTO traveller \( ?name, rollno,/.test(q)) {
            if (failTravellerInsert) throw new Error('test: insert failed');
            addTraveller(conn, { name: params[0], rollno: params[1], routeid: params[11] });
            return [{ affectedRows: 1, insertId: 1 }];
        }
        if (/^INSERT INTO traveller \(rollno, name,.* VALUES \? ON DUPLICATE KEY UPDATE/.test(q)) {
            if (failTravellerInsert) throw new Error('test: insert failed');
            for (const v of params[0]) {
                const existing = db.travellers.find((t) => t.rollno.toLowerCase() === String(v[0]).toLowerCase());
                if (existing) { const before = existing.routeid; existing.routeid = v[9]; later(conn, () => { existing.routeid = before; }); }
                else addTraveller(conn, { rollno: v[0], name: v[1], routeid: v[9] });
            }
            return [{ affectedRows: params[0].length }];
        }
        throw new Error(`route test database: unexpected query: ${q}`);
    };
    const { pool } = fakePool(respond, { onTransaction });
    app.locals.connection = pool;
    return db;
}

const ROUTE = { routeid: 'TEST-R1', routename: 'Test Route', city: 'Test City', totalstages: 3 };
const BUS = { vehicleid: 'TEST-BUS-01', routeid: 'TEST-R1', seatcapacity: 1 };
const traveller = (rollno, stage = 'Test Stop') => ({ name: `Test ${rollno}`, rollno, role: 'Student', year: '1', city: 'Test City', stage, routeid: 'TEST-R1' });
const add = (token, body) => request(app).post('/addTraveller').set('Authorization', `Bearer ${token}`).send(body);

test('two travellers added at once to a bus with one free seat: only one gets it', async () => {
    const db = routeDatabase({ routes: [ROUTE], vehicles: [BUS], stages: [{ stageid: 'ST1', stagename: 'Test Stop', routeid: 'TEST-R1' }] });
    const results = await Promise.all([add(adminA, traveller('TEST-S01')), add(adminB, traveller('TEST-S02'))]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(db.travellers).toHaveLength(1);
});

test('a traveller refused for a full bus leaves no new stage behind', async () => {
    const db = routeDatabase({ routes: [ROUTE], vehicles: [BUS], travellers: [{ rollno: 'TEST-S09', name: 'Already', routeid: 'TEST-R1' }] });
    const res = await add(adminA, traveller('TEST-S01', 'Brand New Stop'));
    expect(res.status).toBe(409);
    expect(db.stages).toEqual([]);
    expect(db.routes[0].totalstages).toBe(3);
});

test('two travellers moved at once onto a bus with one free seat: only one is moved', async () => {
    const db = routeDatabase({
        routes: [ROUTE, { routeid: 'TEST-R2', routename: 'Other', city: 'Test City', totalstages: 3 }], vehicles: [BUS],
        stages: [{ stageid: 'ST1', stagename: 'Test Stop', routeid: 'TEST-R1' }],
        travellers: [{ rollno: 'TEST-S01', name: 'A', routeid: 'TEST-R2' }, { rollno: 'TEST-S02', name: 'B', routeid: 'TEST-R2' }]
    });
    const move = (token, rollno) => request(app).put(`/allocateTraveller/${rollno}`).set('Authorization', `Bearer ${token}`).send({ routeid: 'TEST-R1', stage: 'Test Stop' });
    const results = await Promise.all([move(adminA, 'TEST-S01'), move(adminB, 'TEST-S02')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(db.travellers.filter((t) => t.routeid === 'TEST-R1')).toHaveLength(1);
});

test('two stages added at once to a route with one stage left: only one is added', async () => {
    const db = routeDatabase({ routes: [ROUTE], vehicles: [BUS], stages: [{ stageid: 'ST1', stagename: 'A', routeid: 'TEST-R1' }, { stageid: 'ST2', stagename: 'B', routeid: 'TEST-R1' }] });
    const addStage = (token, stageId) => request(app).post('/addStage').set('Authorization', `Bearer ${token}`)
        .send({ stageId, stageName: `Stop ${stageId}`, city: 'Test City', routeId: 'TEST-R1' });
    const results = await Promise.all([addStage(adminA, 'ST3'), addStage(adminB, 'ST4')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    expect(db.stages.filter((s) => s.routeid === 'TEST-R1')).toHaveLength(3);
});

test('two stages moved at once onto a route with one stage left: only one is moved', async () => {
    const db = routeDatabase({
        routes: [ROUTE, { routeid: 'TEST-R2', routename: 'Other', city: 'Test City', totalstages: 9 }], vehicles: [BUS],
        stages: [{ stageid: 'ST1', stagename: 'A', routeid: 'TEST-R1' }, { stageid: 'ST2', stagename: 'B', routeid: 'TEST-R1' },
            { stageid: 'ST8', stagename: 'X', routeid: 'TEST-R2' }, { stageid: 'ST9', stagename: 'Y', routeid: 'TEST-R2' }]
    });
    const moveStage = (token, id) => request(app).put(`/updateStage/${id}`).set('Authorization', `Bearer ${token}`)
        .send({ stagename: `Moved ${id}`, city: 'Test City', routeid: 'TEST-R1' });
    const results = await Promise.all([moveStage(adminA, 'ST8'), moveStage(adminB, 'ST9')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    expect(db.stages.filter((s) => s.routeid === 'TEST-R1')).toHaveLength(3);
});

describe('import', () => {
    const importRows = (rows) => request(app).post('/importTravellers').set('Authorization', `Bearer ${adminA}`).send({ travellers: rows });

    test('if saving fails, the stages it created are not kept', async () => {
        const db = routeDatabase({ routes: [ROUTE], vehicles: [{ ...BUS, seatcapacity: 10 }], failTravellerInsert: true });
        jest.spyOn(console, 'error').mockImplementation(() => {});
        const res = await importRows([{ ...traveller('TEST-S01', 'New Stop One'), stage_name: 'New Stop One' }, { ...traveller('TEST-S02', 'New Stop Two'), stage_name: 'New Stop Two' }]);
        expect(res.status).toBe(500);
        expect(db.stages).toEqual([]);
        expect(db.routes[0].totalstages).toBe(3);
        expect(db.travellers).toEqual([]);
    });

    test('an import does not put more travellers on a bus than it has seats, even beside another import', async () => {
        const db = routeDatabase({ routes: [ROUTE], vehicles: [{ ...BUS, seatcapacity: 1 }], stages: [{ stageid: 'ST1', stagename: 'Test Stop', routeid: 'TEST-R1' }] });
        await Promise.all([importRows([{ ...traveller('TEST-S01'), stage_name: 'Test Stop' }]), importRows([{ ...traveller('TEST-S02'), stage_name: 'Test Stop' }])]);
        expect(db.travellers.filter((t) => t.routeid === 'TEST-R1')).toHaveLength(1);
    });

    test('more than 5000 rows is refused and nothing is saved', async () => {
        const db = routeDatabase({ routes: [ROUTE], vehicles: [BUS] });
        const rows = Array.from({ length: 5001 }, (_, i) => ({ name: `T${i}`, rollno: `R${i}`, city: 'Test City', stage_name: 'Test Stop' }));
        const res = await importRows(rows);
        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/5000/);
        expect(db.travellers).toEqual([]);
    });
});
