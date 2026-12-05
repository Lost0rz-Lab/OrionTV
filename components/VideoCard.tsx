import React from "react";
import { TouchableOpacity } from "react-native";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { API } from "@/services/api";

import VideoCardMobile from "./VideoCard.mobile";
import VideoCardTablet from "./VideoCard.tablet";
import VideoCardTV from "./VideoCard.tv";

interface VideoCardProps extends React.ComponentProps<typeof TouchableOpacity> {
  id: string;
  source: string;
  title: string;
  poster: string;
  year?: string;
  rate?: string;
  rank?: number;
  sourceName?: string;
  mediaType?: "movie" | "tv";
  doubanId?: string;
  variant?: "poster" | "continue";
  searchWork?: boolean;
  createHandoff?: () => string;
  onWorkSelect?: () => void;
  workSummary?: string;
  progress?: number;
  playTime?: number;
  episodeIndex?: number;
  totalEpisodes?: number;
  onFocus?: () => void;
  onRecordDeleted?: () => void;
  api: API;
}

const VideoCard = React.forwardRef<any, VideoCardProps>((props, ref) => {
  const { deviceType } = useResponsiveLayout();
  const {
    variant: _variant,
    rank: _rank,
    doubanId: _doubanId,
    mediaType: _mediaType,
    searchWork: _searchWork,
    createHandoff: _createHandoff,
    onWorkSelect: _onWorkSelect,
    workSummary: _workSummary,
    ...baseProps
  } = props;

  switch (deviceType) {
    case "mobile":
      return <VideoCardMobile {...baseProps} ref={ref} />;

    case "tablet":
      return <VideoCardTablet {...baseProps} ref={ref} />;

    case "tv":
    default:
      return <VideoCardTV {...props} ref={ref} />;
  }
});

VideoCard.displayName = "VideoCard";

export default VideoCard;
