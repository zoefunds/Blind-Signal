const STROOPS=10000000n;

export function xlmStroops(value:string):bigint{
  if(!/^(0|[1-9][0-9]*)(?:\.[0-9]{1,7})?$/.test(value))throw new Error('INVALID_XLM_AMOUNT');
  const [whole,fraction='']=value.split('.');
  return BigInt(whole)*STROOPS+BigInt(fraction.padEnd(7,'0'));
}

export function trustlineReserve(input:{
  xlmBalance:string;
  sellingLiabilities:string;
  subentryCount:number;
  sponsoringCount:number;
  sponsoredCount:number;
  baseReserveStroops:string|number;
  feeStroops:string|number;
  ledger:number;
}){
  const {subentryCount,sponsoringCount,sponsoredCount}=input;
  if(![subentryCount,sponsoringCount,sponsoredCount,input.ledger].every(Number.isSafeInteger)||
     [subentryCount,sponsoringCount,sponsoredCount].some(n=>n<0))throw new Error('INVALID_RESERVE_COUNTS');
  const units=2n+BigInt(subentryCount)+BigInt(sponsoringCount)-BigInt(sponsoredCount);
  const base=BigInt(input.baseReserveStroops),fee=BigInt(input.feeStroops);
  if(units<0n||base<=0n||fee<=0n)throw new Error('INVALID_RESERVE_PARAMETERS');
  const minimum=units*base;
  const available=xlmStroops(input.xlmBalance)-minimum-xlmStroops(input.sellingLiabilities);
  const required=base+fee;
  return {
    asOfLedger:input.ledger,
    baseReserveStroops:String(base),
    feeStroops:String(fee),
    currentMinimumStroops:String(minimum),
    spendableStroops:String(available>0n?available:0n),
    requiredStroops:String(required),
    shortfallStroops:String(available>=required?0n:required-available),
    canCreateTrustline:available>=required,
  };
}
