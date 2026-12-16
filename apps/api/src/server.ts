import {createApp} from './app.js';
const app=createApp();await app.listen({host:process.env.HOST??'127.0.0.1',port:Number(process.env.PORT??3001)});
for(const signal of ['SIGINT','SIGTERM'] as const)process.on(signal,()=>void app.close());
