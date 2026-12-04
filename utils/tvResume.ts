// Resume only the exact selected source and a valid, unfinished episode.
export function resumeForSource(record:{title:string;year:string;index:number;play_time:number;total_time:number}|null|undefined,detail:{title:string;year:string;episodes:string[]}):{index:number;position:number;percent:number}|null{
 if(!record||record.title!==detail.title||(record.year&&detail.year&&record.year!==detail.year))return null;
 const index=record.index-1;
 if(!Number.isInteger(index)||index<0||index>=detail.episodes.length||!Number.isFinite(record.play_time)||!Number.isFinite(record.total_time)||record.play_time<=0||record.play_time>=record.total_time)return null;
 return {index,position:Math.round(record.play_time*1000),percent:Math.round(record.play_time/record.total_time*100)};
}
