// Express 4 does not notice when an async route handler fails (a rejected promise): the
// request then never gets an answer. This passes such failures to Express's error handling,
// where server.js logs them and answers 500 JSON. (Express 5 does this itself.)
'use strict';
const Layer = require('express/lib/router/layer');

if (!Layer.prototype.__tmsAsyncErrors) {
    const original = Layer.prototype.handle_request;
    Layer.prototype.handle_request = function handleRequest(req, res, next) {
        const fn = this.handle;
        if (fn.length > 3) return original.call(this, req, res, next); // error handlers: unchanged
        try {
            const result = fn(req, res, next);
            if (result && typeof result.then === 'function') result.then(undefined, next);
        } catch (error) {
            next(error);
        }
        return undefined;
    };
    Layer.prototype.__tmsAsyncErrors = true;
}
