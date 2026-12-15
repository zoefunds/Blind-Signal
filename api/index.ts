import type {IncomingMessage,ServerResponse} from 'node:http';
import {createApp} from '../apps/api/src/app.js';
const app=createApp();
const ready=app.ready();
export default async function handler(req:IncomingMessage,res:ServerResponse){await ready;app.server.emit('request',req,res);}
