'use strict';
// Artillery processor hook. Set ACCESS_TOKEN and ROOM_ID only in the load-test environment.
module.exports = {
  beforeRequest: (requestParams, context, ee, next) => {
    const token = process.env.ACCESS_TOKEN;
    if (!token) return next(new Error('ACCESS_TOKEN is required'));
    requestParams.auth = Object.assign({}, requestParams.auth, { token });
    context.vars = context.vars || {};
    context.vars.ROOM_ID = process.env.ROOM_ID || '';
    next();
  }
};
