import React, { memo } from "react";
import {
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  Box,
  Typography,
  Tooltip,
} from "@mui/material";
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
    <Table size="small" className="crystal-table address-subtable">
      <TableHead>
        <TableRow>
          <TableCell>Name</TableCell>
          <TableCell>Address</TableCell>
          <TableCell>On-Chain</TableCell>
          <TableCell>Mempool</TableCell>
          <TableCell>
            <Box className="crystal-flex crystal-flex-start crystal-gap-1">
              <Tooltip
                describeChild
                title="Live tracking via your configured Mempool server WebSocket"
                arrow
              >
                <Typography
                  component="span"
                  variant="body2"
                  tabIndex={0}
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 0.5,
                  }}
                >
                  Live
                </Typography>
              </Tooltip>
            </Box>
          </TableCell>
          <TableCell aria-label="Actions" />
        </TableRow>
      </TableHead>
      <TableBody data-testid={dataTestId}>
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
      </TableBody>
    </Table>
  );
};

export default memo(AddressTable);
