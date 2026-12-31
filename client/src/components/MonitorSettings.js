import React from "react";
import {
  NotificationsActive as NotificationsActiveIcon,
  CheckCircle as CheckCircleIcon,
} from "./icons.js";
import Select from "./ui/Select.js";

const FIELDS = [
  ["chain_in", "Chain In"],
  ["chain_out", "Chain Out"],
  ["mempool_in", "Mempool In"],
  ["mempool_out", "Mempool Out"],
];

const OPTIONS = [
  {
    value: "alert",
    label: "Alert",
    icon: (
      <NotificationsActiveIcon
        className="crystal-text-warning"
        style={{ fontSize: "1rem" }}
      />
    ),
  },
  {
    value: "auto-accept",
    label: "Auto Accept",
    icon: (
      <CheckCircleIcon
        className="crystal-text-success"
        style={{ fontSize: "1rem" }}
      />
    ),
  },
];

const MonitorSettings = ({
  value,
  onChange,
  title = "Monitoring Settings",
}) => (
  <>
    {title && <h3 className="monitor-title">{title}</h3>}
    <div className="crystal-columns">
      {FIELDS.map(([field, label]) => (
        <Select
          key={field}
          label={label}
          value={value[field]}
          options={OPTIONS}
          onChange={(setting) => onChange({ ...value, [field]: setting })}
          data-testid={`address-monitor-${field.replace("_", "-")}`}
        />
      ))}
    </div>
  </>
);

export default MonitorSettings;
