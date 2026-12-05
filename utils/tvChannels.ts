// Content channel is presentation identity; provider media type remains movie/tv.
export type TVChannel="movie"|"tv"|"anime"|"documentary";
const feeds={
 movie:{label:"电影",type:"movie",tag:"热门"},
 tv:{label:"电视剧",type:"tv",tag:"热门"},
 anime:{label:"动漫",type:"tv",tag:"日本动画"},
 documentary:{label:"纪录片",type:"tv",tag:"纪录片"}
} as const;
export function channelForFeed(type:"movie"|"tv",tag:unknown):TVChannel{
 if(type==="movie")return "movie";
 return tag==="日本动画"?"anime":tag==="纪录片"?"documentary":"tv";
}
export function channelFeed(channel:TVChannel){return feeds[channel];}
export function channelAvailable(channel:TVChannel,categories?:{movie:string[];tv:string[]}){
 const feed=channelFeed(channel);
 return Array.isArray(categories?.[feed.type])&&categories![feed.type].includes(feed.tag);
}
