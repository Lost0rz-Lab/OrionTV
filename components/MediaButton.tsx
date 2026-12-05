import React, { ComponentProps } from "react";
import { StyledButton } from "./StyledButton";
import { StyleSheet, View, Text } from "react-native";
import {isNativeTV} from "@/components/tv/TVFocusGate";

type StyledButtonProps = ComponentProps<typeof StyledButton> & {
  timeLabel?: string;
  label?:string;
};

export const MediaButton = ({ timeLabel,label,children,...props }: StyledButtonProps) => (
  <View>
    <StyledButton {...props} accessibilityLabel={label} style={[styles.mediaControlButton,isNativeTV&&styles.tvButton,props.style]} variant="ghost">
      {isNativeTV?<View style={styles.tvContent}>{children}<Text style={styles.tvLabel}>{label}{timeLabel?" "+timeLabel:""}</Text></View>:children}
    </StyledButton>
    {!isNativeTV&&timeLabel && <Text style={styles.timeLabel}>{timeLabel}</Text>}
  </View>
);

const styles = StyleSheet.create({
  mediaControlButton: {
    padding: 12,
    minWidth: 80,
  },
  tvButton:{minWidth:124,padding:4},
  tvContent:{alignItems:"center",justifyContent:"center",gap:8,minHeight:68},
  tvLabel:{fontSize:22,color:"white",fontWeight:"600"},
  timeLabel: {
    position: "absolute",
    top: 14,
    right: 12,
    color: "white",
    fontSize: 10,
    fontWeight: "bold",
    backgroundColor: "rgba(0,0,0,0.6)",
    paddingHorizontal: 4,
    borderRadius: 3,
  },
});
