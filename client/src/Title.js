import * as React from "react";
import Typography from "@mui/material/Typography";
import "./theme.css";

function Title({ children, sx, noWrap }) {
  return (
    <Typography
      component="h2"
      variant="h6"
      noWrap={noWrap}
      sx={[
        {
          color: "var(--theme-secondary)",
          textShadow: "0 0 10px var(--theme-glow-secondary)",
          fontFamily: '"Roboto Mono", monospace',
          letterSpacing: "0.1em",
          marginBottom: "1rem",
        },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
      gutterBottom
    >
      {children}
    </Typography>
  );
}

export default Title;
