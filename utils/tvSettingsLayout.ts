// tvOS uses logical points, not physical 4K pixels. Keep the same
// reading scale and safe margins across 1080p and 4K devices.
export const tvSettingsLayout = {
  width:"74%" as const,maxWidth:1320,top:60,bottom:72,
  pageTitle:44,title:30,body:24,description:22,input:28,fieldHeight:72,
  sectionPadding:28,sectionGap:24,
};
