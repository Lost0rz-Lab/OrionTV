import React from 'react';
import { TouchableOpacity } from 'react-native';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { API } from '@/services/api';

// 导入不同平台的VideoCard组件
import VideoCardMobile from './VideoCard.mobile';
import VideoCardTablet from './VideoCard.tablet';
import VideoCardTV from './VideoCard.tv';

interface VideoCardProps extends React.ComponentProps<typeof TouchableOpacity> {
  id: string;
  source: string;
  title: string;
  poster: string;
  year?: string;
  rate?: string;
  sourceName?: string;
  mediaType?: "movie"|"tv";
  doubanId?: string;
  variant?: "poster"|"continue";
  searchWork?: boolean;
  createHandoff?:()=>string;
  onWorkSelect?:()=>void;
  workSummary?: string;
  progress?: number;
  playTime?: number;
  episodeIndex?: number;
  totalEpisodes?: number;
  onFocus?: () => void;
  onRecordDeleted?: () => void;
  api: API;
}

/**
 * 响应式VideoCard组件
 * 根据设备类型自动选择合适的VideoCard实现
 */
const VideoCard = React.forwardRef<any, VideoCardProps>((props, ref) => {
  const { deviceType } = useResponsiveLayout();
  const {
    variant: _variant,
    doubanId: _doubanId,
    mediaType: _mediaType,
    searchWork: _searchWork,
    createHandoff: _createHandoff,
    onWorkSelect: _onWorkSelect,
    workSummary: _workSummary,
    ...baseProps
  } = props;

  switch (deviceType) {
    case 'mobile':
      return <VideoCardMobile {...baseProps} ref={ref} />;

    case 'tablet':
      return <VideoCardTablet {...baseProps} ref={ref} />;

    case 'tv':
    default:
      return <VideoCardTV {...props} ref={ref} />;
  }
});

VideoCard.displayName = 'VideoCard';

export default VideoCard;
