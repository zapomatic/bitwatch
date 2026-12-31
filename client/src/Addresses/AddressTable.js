import React, { memo } from "react";
import Tooltip from "../components/ui/Tooltip.js";
import AddressRow from "./AddressRow";

const AddressTable = ({
  addresses,
  collectionName,
  descriptorName,
  extendedKeyName,
  displayBtc,
  setNotification,
  onDelete,
  onEditAddress,
  dataTestId,
  apiEndpoint,
}) => {
  return (
    <table className="crystal-table address-subtable">
      <thead>
        <tr>
          <th>Name</th>
          <th>Address</th>
          <th>On-Chain</th>
          <th>Mempool</th>
          <th>
            <Tooltip
              describeChild
              title="Live tracking via your configured Mempool server WebSocket"
            >
              <span tabIndex={0}>Live</span>
            </Tooltip>
          </th>
          <th aria-label="Actions" />
        </tr>
      </thead>
      <tbody data-testid={dataTestId}>
        {addresses.map((address) => (
          <AddressRow
            // Earlier versions could save one address at several indices
            key={
              address.index === undefined
                ? address.address
                : `${address.address}-${address.index}`
            }
            address={address}
            collectionName={collectionName}
            descriptorName={descriptorName}
            extendedKeyName={extendedKeyName}
            displayBtc={displayBtc}
            setNotification={setNotification}
            onDelete={onDelete}
            onEditAddress={onEditAddress}
            apiEndpoint={apiEndpoint}
          />
        ))}
      </tbody>
    </table>
  );
};

export default memo(AddressTable);
