import React from "react";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import MobileTabContainer from "./MobileTabContainer";
import TabletSidebarNavigator from "./TabletSidebarNavigator";

interface ResponsiveNavigationProps {
  children: React.ReactNode;
}

const ResponsiveNavigation: React.FC<ResponsiveNavigationProps> = ({ children }) => {
  const { deviceType } = useResponsiveLayout();

  switch (deviceType) {
    case "mobile":
      return <MobileTabContainer>{children}</MobileTabContainer>;

    case "tablet":
      return <TabletSidebarNavigator>{children}</TabletSidebarNavigator>;

    case "tv":
    default:
      return <>{children}</>;
  }
};

export default ResponsiveNavigation;
