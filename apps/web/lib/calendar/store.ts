import 'server-only';
import {CalendarError,type CalendarDb,type CalendarRange,type CalendarEventPage,type CalendarMutation,type CalendarReceipt,type CalendarFailure} from './types';
import {calendarFields,calendarId,parseCalendarRange,parseCalendarMutation} from './validate';
type CalendarRpcDb={rpc(name:'calendar_event_list'|'calendar_event_apply',input:{p_input:CalendarRange|CalendarMutation}):Promise<{data:unknown;error:unknown}>};
const codes:CalendarFailure['code'][]=['UNAUTHORIZED','NOT_FOUND','INVALID_INPUT','CONFLICT','UNAVAILABLE'];
function result<T>(data:unknown,error:unknown):T {
 if(error||!data||typeof data!=='object')throw new CalendarError('UNAVAILABLE');
 const failed=data as CalendarFailure;
 if(failed.ok===false)throw new CalendarError(codes.includes(failed.code)?failed.code:'UNAVAILABLE');
 return data as T;
}
export async function listCalendarEvents(db:CalendarDb,range:CalendarRange):Promise<CalendarEventPage>{
 const {data,error}=await (db as unknown as CalendarRpcDb).rpc('calendar_event_list',{p_input:parseCalendarRange(range)});
 return result<CalendarEventPage>(data,error);
}
export async function mutateCalendarEvent(db:CalendarDb,input:CalendarMutation):Promise<CalendarReceipt>{
 const {data,error}=await (db as unknown as CalendarRpcDb).rpc('calendar_event_apply',{p_input:parseCalendarMutation(input)});
 const receipt=result<CalendarReceipt>(data,error);
 if(receipt.ok!==true||!receipt.mutationId||!receipt.event?.id)throw new CalendarError('UNAVAILABLE');
 return receipt;
}

export async function linkCalendarRun(db:CalendarDb,input:unknown){
 calendarFields(input,['operation','eventId','expectedVersion','projectId','taskId','runId','idempotencyKey']);
 for(const field of ['eventId','projectId','taskId','runId','idempotencyKey'])calendarId(input[field]);
 const version=input.expectedVersion;
 if(input.operation!=='link_run'||typeof version!=='number'||!Number.isInteger(version)||version<1||version>2147483647){
  throw new CalendarError('INVALID_INPUT');
 }
 const linkedDb=db as unknown as {rpc(name:'calendar_link_existing_run',input:{p_input:Record<string,unknown>}):Promise<{data:unknown;error:unknown}>};
 const {data,error}=await linkedDb.rpc('calendar_link_existing_run',{p_input:input});
 const receipt=result<{ok:true;event:{id:string};taskId:string;runId:string;replayed:boolean}>(data,error);
 if(receipt.ok!==true||receipt.event?.id!==String(input.eventId).toLowerCase()||receipt.taskId!==String(input.taskId).toLowerCase()||receipt.runId!==String(input.runId).toLowerCase()){
  throw new CalendarError('UNAVAILABLE');
 }
 return receipt;
}
