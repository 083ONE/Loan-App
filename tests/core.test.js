const C=require('../www/core.js');
const assert=require('assert');
// 1: 10000 @3%/month, 5 months, emi => interest 300*5=1500, total 11500, each 2300
let l={principal:10000,rate:3,ratePer:'month',mode:'emi',periods:5,start:'2026-01-31',payments:[]};
let s=C.status(l,'2026-02-10');
assert.equal(s.total,11500); assert.equal(s.items[0].amount,2300);
assert.equal(s.items[0].due,'2026-02-28'); assert.equal(s.items[1].due,'2026-03-31'); assert.equal(s.endDate,'2026-06-30');
assert.equal(s.interestTotal,1500);
// 2: interest-only weekly: 5000 @3%/week 4 weeks => 150 x3, last 5150
l={principal:5000,rate:3,ratePer:'week',mode:'interest',periods:4,start:'2026-12-01',payments:[]};
s=C.status(l,'2026-12-20');
assert.deepEqual(s.items.map(x=>x.amount),[150,150,150,5150]);
assert.equal(s.items[0].due,'2026-12-08'); assert.equal(s.total,5600);
assert.equal(s.overdueCount,2); assert.equal(s.overdueAmt,300);
// 3: payments allocate sequentially, partial
l.payments=[{amount:200}];
s=C.status(l,'2026-12-20');
assert.equal(s.items[0].left,0); assert.equal(s.items[1].left,100); assert.equal(s.overdueAmt,100); assert.equal(s.balance,5400);
// 4: settled
l.payments=[{amount:5600}]; s=C.status(l,'2027-02-01');
assert.ok(s.settled); assert.equal(s.balance,0); assert.equal(s.overdueAmt,0);
// 5: daily rounding: 1000 @1%/day 3 days emi => total 1030 => 343.33,343.33,343.34
l={principal:1000,rate:1,ratePer:'day',mode:'emi',periods:3,start:'2026-12-17',payments:[]};
s=C.status(l,'2026-12-17');
assert.deepEqual(s.items.map(x=>x.amount),[343.33,343.33,343.34]);
assert.equal(s.items.reduce((a,b)=>a+b.amount,0).toFixed(2),'1030.00');
// 6: due today
s=C.status(l,'2026-12-18'); assert.equal(s.dueTodayAmt,343.33);
// 7: reminder plan groups by date
let plan=C.reminderPlan([l,{...l,name:'B',principal:2000}],'2026-12-17',60);
assert.equal(plan.length,3); assert.equal(plan[0].entries.length,2);
// 8: zero rate
l={principal:1000,rate:0,ratePer:'month',mode:'emi',periods:2,start:'2026-12-17',payments:[]};
assert.equal(C.status(l).total,1000);
console.log('all core tests passed');
