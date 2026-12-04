import {resumeForSource} from "../utils/tvResume";
test("resume preserves exact episode index and converts seconds to milliseconds",()=>{
 const detail={title:"剧集",year:"2026",episodes:["a","b"]};
 const record={title:"剧集",year:"2026",index:2,play_time:45,total_time:100};
 expect(resumeForSource(record,detail)).toEqual({index:1,position:45000,percent:45});
 expect(resumeForSource({...record,index:3},detail)).toBeNull();
 expect(resumeForSource({...record,year:"2025"},detail)).toBeNull();
 expect(resumeForSource({...record,play_time:100},detail)).toBeNull();
 expect(resumeForSource(null,detail)).toBeNull();
});
