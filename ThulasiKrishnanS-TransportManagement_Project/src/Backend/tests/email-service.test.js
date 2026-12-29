// Finding F38: nodemailer up to 10.1.3 has known security advisories (address parsing,
// header injection, denial of service). The backend must use a fixed version, and
// utils/emailService.js must keep working with it. No mail is sent by these tests.
'use strict';
const nodemailer = require('nodemailer');
const installed = require('nodemailer/package.json').version;

const atLeast = (version, minimum) => {
    const a = version.split('.').map(Number);
    const b = minimum.split('.').map(Number);
    for (let i = 0; i < 3; i += 1) {
        if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
    }
    return true;
};

test('installed nodemailer is outside the advisory range (<= 10.1.3)', () => {
    expect(atLeast(installed, '10.1.4')).toBe(true);
});

test('emailService passes sender, recipient, subject, text and html to nodemailer', async () => {
    const sent = [];
    const realCreateTransport = nodemailer.createTransport.bind(nodemailer);
    const spy = jest.spyOn(nodemailer, 'createTransport').mockImplementation(() => {
        // jsonTransport builds the message without any network connection.
        const real = realCreateTransport({ jsonTransport: true });
        return { sendMail: async (options) => { const info = await real.sendMail(options); sent.push(JSON.parse(info.message)); return info; } };
    });
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const { sendEmail } = require('../utils/emailService');
    const result = await sendEmail('driver@example.test', 'Test subject', 'Test text', '<p>Test html</p>');
    spy.mockRestore();
    log.mockRestore();

    expect(result.success).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toEqual([{ address: 'driver@example.test', name: '' }]);
    expect(sent[0].subject).toBe('Test subject');
    expect(sent[0].text).toBe('Test text');
    expect(sent[0].html).toBe('<p>Test html</p>');
});
