import {database} from '../apps/api/src/runtime.js';
import {indexOnce} from '../apps/indexer/src/index.js';

const sql=database();
let previousCursor:string|undefined;
let complete=false;
let totalEvents=0;
try{
  for(let batch=1;batch<=50;batch++){
    const result=await indexOnce(sql);
    totalEvents+=result.events;
    console.log(JSON.stringify({batch,...result}));
    if(result.coverageGap)throw new Error('INDEX_COVERAGE_GAP_REQUIRES_OPERATOR_REVIEW');
    if(!result.backlog){
      complete=true;
      console.log(JSON.stringify({status:'complete',batches:batch,totalEvents,ledger:result.ledger}));
      break;
    }
    if(!result.cursor||result.cursor===previousCursor)throw new Error('INDEX_CURSOR_DID_NOT_ADVANCE');
    previousCursor=result.cursor;
  }
  if(!complete)throw new Error('INDEX_REBUILD_BATCH_LIMIT');
}finally{await sql.end();}
