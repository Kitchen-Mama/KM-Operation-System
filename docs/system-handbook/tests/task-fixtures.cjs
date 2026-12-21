'use strict';
const M=require('../web/task-model.js'),C=require('../web/data/tasks.js');
function unansweredState(){
  const s=M.initial(C);
  for(const id of ['P2-DEC-DRAFT-CANCEL','P2-DEC-PO-REUSE','P2-DEC-PO-HOLD','P2-DEC-BLANK-FC']){
    const t=s.tasks.find(t=>t.id===id);t.decision.choice='';t.status='ready';t.steps.forEach(step=>step.done=false);
  }
  return M.validate(s);
}
function preInteractionHandoffState(){
  const s=M.initial(C),t=s.tasks.find(t=>t.id==='ONE-C-20');
  t.owner='claude';t.status='doing';t.steps=t.steps.filter(x=>x.id!=='owner-confirm').map(x=>({...x,done:false}));
  delete t.handoff;delete t.technicalReview;
  return M.validate(s);
}
module.exports={unansweredState,preInteractionHandoffState};
