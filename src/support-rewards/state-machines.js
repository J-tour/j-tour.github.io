export const STATE_TRANSITIONS = Object.freeze({
  order:{draft:["pending_payment","cancelled"],pending_payment:["paid","payment_failed","cancelled"],payment_failed:["pending_payment","cancelled"],paid:["partially_refunded","refunded"],partially_refunded:["partially_refunded","refunded"],cancelled:[],refunded:[]},
  payment:{created:["pending","failed","cancelled"],pending:["succeeded","failed","cancelled"],succeeded:["partially_refunded","refunded"],partially_refunded:["partially_refunded","refunded"],failed:[],cancelled:[],refunded:[]},
  refund:{requested:["approved","rejected"],approved:["processing","rejected"],processing:["succeeded","failed"],failed:["processing","rejected"],succeeded:[],rejected:[]},
  credential:{applying:["needs_more_information","issued","rejected"],needs_more_information:["applying","issued","rejected"],issued:["expired","superseded"],expired:["superseded"],rejected:[],superseded:[]},
  reminder:{pending:["processing","cancelled"],processing:["sent","failed"],failed:["processing","cancelled"],sent:[],cancelled:[]},
  notification:{pending:["processing","cancelled"],processing:["sent","failed"],failed:["processing","cancelled"],sent:[],cancelled:[]},
  ledgerJournal:{draft:["posted"],posted:["reversed"],reversed:[]}
});
export function canTransition(entity,from,to){return Boolean(STATE_TRANSITIONS[entity]?.[from]?.includes(to));}
export function assertTransition(entity,from,to){
  if(!canTransition(entity,from,to)) throw Object.assign(new Error("Invalid "+entity+" transition: "+from+" -> "+to),{code:"INVALID_STATE_TRANSITION",status:409});
  return true;
}
export function assertBalancedJournal({currency,entries}){
  if(!currency||!Array.isArray(entries)||entries.length<2) throw Object.assign(new Error("A journal requires a currency and at least two entries"),{code:"INVALID_JOURNAL",status:422});
  let debit=0,credit=0;
  for(const entry of entries){
    if(entry.currency!==currency||!Number.isSafeInteger(entry.amountMinor)||entry.amountMinor<=0) throw Object.assign(new Error("Journal entries require one currency and positive integer minor units"),{code:"INVALID_JOURNAL_ENTRY",status:422});
    if(entry.side==="debit") debit+=entry.amountMinor;
    else if(entry.side==="credit") credit+=entry.amountMinor;
    else throw Object.assign(new Error("Journal entry side must be debit or credit"),{code:"INVALID_JOURNAL_ENTRY",status:422});
    if(!Number.isSafeInteger(debit)||!Number.isSafeInteger(credit)) throw Object.assign(new Error("Journal total exceeds safe integer range"),{code:"INVALID_JOURNAL",status:422});
  }
  if(debit===0||debit!==credit) throw Object.assign(new Error("Journal debits and credits must balance"),{code:"UNBALANCED_JOURNAL",status:422});
  return {currency,debitTotalMinor:debit,creditTotalMinor:credit};
}
