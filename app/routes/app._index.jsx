import { useState, useEffect } from "react";
import {
  Page,
  Layout,
  Text,
  Card,
  TextField,
  Button,
  BlockStack,
  Select,
  Box,
  Banner,
  IndexTable,
  useIndexResourceState,
  Spinner,
  Modal,
  Divider,
  Badge,
  InlineStack,
} from "@shopify/polaris";
import { useLoaderData } from "@remix-run/react";
import { authenticate } from "../shopify.server";
import jsPDF from "jspdf";
import QRCode from "qrcode";

const cities = [
  "Karachi", "Lahore", "Islamabad", "Rawalpindi", "Faisalabad", "Multan", "Peshawar", "Quetta", "Sialkot", "Hyderabad",
  "Gujranwala", "Bahawalpur", "Sargodha", "Sukkur", "Abbottabad", "Mardan", "Swat", "Dera Ghazi Khan", "Sheikhupura", "Jhelum"
];

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  return {
    shopifyStoreName: session.shop.split(".")[0],
    shopifyStoreUrl: `https://${session.shop}`,
  };
};

function RushrrDashboard({ token }) {
  const [orders, setOrders] = useState([]);
  const [bookedOrders, setBookedOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeOrder, setActiveOrder] = useState(null);
  const [originalOrder, setOriginalOrder] = useState(null);
  const [editedOrder, setEditedOrder] = useState(null);
  console.log(editedOrder)
  const [bookingLoading, setBookingLoading] = useState(false);

  useEffect(() => {
    const fetchOrders = async () => {
      try {
        const res = await fetch("api/orders", { method: "GET" });
        const data = await res.json();
        if (data.success) {
          setOrders(data.orders);
        }
      } catch (err) {
        console.error("Failed to fetch orders", err);
      } finally {
        setLoading(false);
      }
    };

    fetchOrders();
  }, [token]);

  const { selectedResources, allResourcesSelected, handleSelectionChange } =
    useIndexResourceState(orders);

 const handleEditClick = (order) => {
  setActiveOrder(order);

  const mapped = mapOrderForEditing(order);
  setEditedOrder(mapped);
  setOriginalOrder(mapped); // Save baseline
};

function getAllowedOrderUpdates(original, edited) {
  const updates = {};

  if (original.customerEmail !== edited.customerEmail) {
    updates.email = edited.customerEmail;
  }

  if (original.currency !== edited.currency) {
    updates.currency = edited.currency;
  }

  if (original.totalPrice !== edited.totalPrice) {
    updates.total_price = edited.totalPrice;
  }

  // SHIPPING ADDRESS CHANGES
  const shippingChangedFields = {};
  if (original.shippingAddress?.city !== edited.shippingAddress?.city) {
    shippingChangedFields.city = edited.shippingAddress.city;
  }
  if (original.shippingAddress?.phone !== edited.shippingAddress?.phone) {
    shippingChangedFields.phone = edited.shippingAddress.phone;
  }
  if (original.shippingAddress?.address1 !== edited.shippingAddress?.address1) {
    shippingChangedFields.address1 = edited.shippingAddress.address1;
  }
  if (Object.keys(shippingChangedFields).length > 0) {
    updates.shipping_address = shippingChangedFields;
  }

  // BILLING ADDRESS CHANGES
  const billingChangedFields = {};
  if (original.billingAddress?.city !== edited.billingAddress?.city) {
    billingChangedFields.city = edited.billingAddress.city;
  }
  if (original.billingAddress?.address1 !== edited.billingAddress?.address1) {
    billingChangedFields.address1 = edited.billingAddress.address1;
  }
  if (Object.keys(billingChangedFields).length > 0) {
    updates.billing_address = billingChangedFields;
  }

  return updates;
}





  const handleSaveEdit = async () => {
  if (!activeOrder?.id || !originalOrder) return;

  const updates = getAllowedOrderUpdates(originalOrder, editedOrder);

  if (Object.keys(updates).length === 0) {
    alert("No changes to save.");
    return;
  }

  try {
    const res = await fetch(`https://backend.rushr-admin.com/api/orders/update?id=${activeOrder.id}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify(updates),
    });

    const data = await res.json();

    if (res.ok) {
      alert("Order updated successfully!");
      setActiveOrder(null);
    } else {
      alert(data?.message || "Update failed.");
    }
  } catch (err) {
    console.error("Update error:", err);
    alert("An error occurred while updating the order.");
  }
};






  const handleUploadBookings = async () => {
  if (selectedResources.length === 0) {
    alert("Please select at least one order.");
    return;
  }

  setBookingLoading(true);

  try {
    // Filter selected orders
    const selectedOrders = orders.filter(order => selectedResources.includes(order.id));

    // Extract their Shopify Order IDs
    const shopifyOrderIds = selectedOrders.map(order => order.shopifyOrderId);

    const res = await fetch("https://backend.rushr-admin.com/api/orders/book", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ orderId: shopifyOrderIds }), // <-- note: plural
    });

    const data = await res.json();

    if (res.ok && data.success) {
      // Generate airway bills
      for (const order of selectedOrders) {
        await generateAirwayBill(order);
      }

      setBookedOrders((prev) => [...prev, ...selectedOrders]);
      const remaining = orders.filter(order => !selectedResources.includes(order.id));
      setOrders(remaining);

      alert(`${selectedOrders.length} order(s) booked successfully! Airway bills have been downloaded.`);
    } else {
      alert(data.message || "Booking failed");
    }
  } catch (err) {
    console.error("Booking failed:", err);
    alert("An error occurred while booking orders.");
  } finally {
    setBookingLoading(false);
  }
};


  const selectedOrders = orders.filter((order) => order.status === "unbooked");

  const rows = selectedOrders.map((order, index) => {
    const shopifyData = order.shopifyOrderData || {};
    const customer = shopifyData.customer || {};
    const billingAddress = shopifyData.billing_address || {};
    const shippingAddress = shopifyData.shipping_address || {};

    return (
      <IndexTable.Row
        id={order.id}
        key={order.id}
        selected={selectedResources.includes(order.id)}
        position={index}
      >
        <IndexTable.Cell>
          <Text variant="bodyMd" fontWeight="medium">
            {index + 1}
          </Text>
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Badge tone="info">{shopifyData.order_number || "-"}</Badge>
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Text variant="bodyMd" fontWeight="medium">
            {`${customer.first_name || ""} ${customer.last_name || ""}`}
          </Text>
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Badge tone="attention">{billingAddress.city || "-"}</Badge>
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Text variant="bodyMd">{order.codCollected ?? "N/A"}</Text>
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Badge tone="warning">{order.status || "Unbooked"}</Badge>
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Text variant="bodyMd" color="subdued">
            {shippingAddress.address1 || "N/A"}
          </Text>
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Text variant="bodyMd" fontWeight="semibold" color="success">
            {`${shopifyData.total_price || "0.00"} ${
              shopifyData.currency || "PKR"
            }`}
          </Text>
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Button size="slim" onClick={() => handleEditClick(order)}>
            Edit
          </Button>
        </IndexTable.Cell>
      </IndexTable.Row>
    );
  });

  if (loading) {
    return (
      <Page fullWidth>
        <Layout>
          <Layout.Section>
            <Card>
              <Box padding="800" textAlign="center">
                <Spinner size="large" />
                <Box paddingBlockStart="400">
                  <Text variant="headingMd">Loading orders...</Text>
                </Box>
              </Box>
            </Card>
          </Layout.Section>
        </Layout>
      </Page>
    );
  }

  return (
    <Page fullWidth>
      <Layout>
        {/* Modern Header */}
        <Layout.Section>
          <Card>
            <Box padding="600">
              <InlineStack align="space-between" blockAlign="center">
                <InlineStack gap="400" blockAlign="center">
                  <img
                    src="https://res.cloudinary.com/dgiqiysh5/image/upload/v1750681695/WhatsApp_Image_2025-06-23_at_16.02.36_vyjear.jpg"
                    alt="Rushrr Logo"
                    style={{ 
                      height: "50px", 
                      borderRadius: "8px",
                      boxShadow: "0 2px 8px rgba(0,0,0,0.1)"
                    }}
                  />
                  <BlockStack gap="100">
                    <Text variant="headingLg" as="h1">
                      📦 Rushrr Courier Dashboard
                    </Text>
                    <Text variant="bodyMd" color="subdued">
                      Manage and book orders from your Shopify store with automated airway bill generation
                    </Text>
                  </BlockStack>
                </InlineStack>
                <Box>
                  <Badge tone="success" size="large">
                    {selectedOrders.length} Unbooked Orders
                  </Badge>
                </Box>
              </InlineStack>
            </Box>
          </Card>
        </Layout.Section>

        {/* Statistics Cards */}
        <Layout.Section>
          <InlineStack gap="400">
            <div style={{ flex: 1 }}>
              <Card>
                <Box padding="400" textAlign="center">
                  <Text variant="headingXl" color="success">
                    {selectedOrders.length}
                  </Text>
                  <Text variant="bodyMd" color="subdued">
                    Unbooked Orders
                  </Text>
                </Box>
              </Card>
            </div>
            <div style={{ flex: 1 }}>
              <Card>
                <Box padding="400" textAlign="center">
                  <Text variant="headingXl" color="info">
                    {bookedOrders.length}
                  </Text>
                  <Text variant="bodyMd" color="subdued">
                    Booked Orders
                  </Text>
                </Box>
              </Card>
            </div>
           
          </InlineStack>
        </Layout.Section>

        {/* Unbooked Orders Table */}
        <Layout.Section>
          <Card>
            <Box padding="400">
              <InlineStack align="space-between" blockAlign="center">
                <Text variant="headingMd">Unbooked Orders</Text>
                <Button 
                  variant="primary" 
                  onClick={handleUploadBookings}
                  loading={bookingLoading}
                  disabled={selectedResources.length === 0}
                  size="large"
                >
                  {bookingLoading ? 'Booking & Generating Bills...' : `Book ${selectedResources.length} Orders`}
                </Button>
              </InlineStack>
            </Box>
            
            <IndexTable
              resourceName={{ singular: "order", plural: "orders" }}
              itemCount={selectedOrders.length}
              selectedItemsCount={
                allResourcesSelected ? "All" : selectedResources.length
              }
              onSelectionChange={handleSelectionChange}
              headings={[
                { title: "#" },
                { title: "Order #" },
                { title: "Customer" },
                { title: "City" },
                { title: "COD" },
                { title: "Status" },
                { title: "Shipping Address" },
                { title: "Amount" },
                { title: "Actions" }
              ]}
              selectable
            >
              {rows}
            </IndexTable>
          </Card>
        </Layout.Section>

        {/* Booked Orders Table */}
        {bookedOrders.length > 0 && (
          <Layout.Section>
            <Card>
              <Box padding="400">
                <Text variant="headingMd">Recently Booked Orders</Text>
              </Box>
              
              <IndexTable
                resourceName={{
                  singular: "booked order",
                  plural: "booked orders"
                }}
                itemCount={bookedOrders.length}
                headings={[
                  { title: "#" },
                  { title: "Order #" },
                  { title: "Customer" },
                  { title: "City" },
                  { title: "COD" },
                  { title: "Status" },
                  { title: "Shipping Address" },
                  { title: "Amount" },
                  { title: "Airway Bill" }
                ]}
                selectable={false}
              >
                {bookedOrders.map((order, index) => {
                  const shopifyData = order.shopifyOrderData || {};
                  const customer = shopifyData.customer || {};
                  const billingAddress = shopifyData.billing_address || {};
                  const shippingAddress = shopifyData.shipping_address || {};

                  return (
                    <IndexTable.Row
                      id={`booked-${order.id}`}
                      key={order.id}
                      position={index}
                    >
                      <IndexTable.Cell>
                        <Text variant="bodyMd" fontWeight="medium">
                          {index + 1}
                        </Text>
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        <Badge tone="info">{shopifyData.order_number || "-"}</Badge>
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        <Text variant="bodyMd" fontWeight="medium">
                          {`${customer.first_name || ""} ${customer.last_name || ""}`}
                        </Text>
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        <Badge tone="attention">{billingAddress.city || "-"}</Badge>
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        <Text variant="bodyMd">{order.codCollected ?? "N/A"}</Text>
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        <Badge tone="success">Booked</Badge>
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        <Text variant="bodyMd" color="subdued">
                          {shippingAddress.address1 || "N/A"}
                        </Text>
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        <Text variant="bodyMd" fontWeight="semibold" color="success">
                          {`${shopifyData.total_price || "0.00"} ${
                            shopifyData.currency || "PKR"
                          }`}
                        </Text>
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        <Button 
                          size="slim" 
                          onClick={() => generateAirwayBill(order)}
                          tone="success"
                        >
                          Download Bill
                        </Button>
                      </IndexTable.Cell>
                    </IndexTable.Row>
                  );
                })}
              </IndexTable>
            </Card>
          </Layout.Section>
        )}
      </Layout>

      {/* Edit Order Modal */}
      {activeOrder && (
        <Modal
          open
          onClose={() => setActiveOrder(null)}
          title={`Edit Order #${activeOrder.orderNumber}`}
          primaryAction={{
            content: "Save Changes",
            onAction: handleSaveEdit,
          }}
          secondaryActions={[
            { content: "Cancel", onAction: () => setActiveOrder(null) }
          ]}
        >
          <Modal.Section>
            <BlockStack gap="400">
              <TextField
                label="Customer Name"
                value={editedOrder.customerName || ""}
                onChange={(val) => setEditedOrder({ ...editedOrder, customerName: val })}
              />
              <TextField
                label="Customer Email"
                value={editedOrder.customerEmail || ""}
                onChange={(val) => setEditedOrder({ ...editedOrder, customerEmail: val })}
              />
              <Select
                label="City"
                options={cities.map((city) => ({ label: city, value: city }))}
                value={editedOrder.shippingAddress?.city || ""}
                onChange={(val) =>
                  setEditedOrder({
                    ...editedOrder,
                    shippingAddress: {
                      ...editedOrder.shippingAddress,
                      city: val,
                    },
                  })
                }
              />
              <TextField
                label="Billing Address"
                value={editedOrder.billingAddress?.address1 || ""}
                onChange={(val) =>
                  setEditedOrder({
                    ...editedOrder,
                    billingAddress: {
                      ...editedOrder.billingAddress,
                      address1: val,
                    },
                  })
                }
              />
              <TextField
                label="Shipping Address"
                value={editedOrder.shippingAddress?.address1 || ""}
                onChange={(val) =>
                  setEditedOrder({
                    ...editedOrder,
                    shippingAddress: {
                      ...editedOrder.shippingAddress,
                      address1: val,
                    },
                  })
                }
              />
              <TextField
                label="Phone (Shipping)"
                value={editedOrder.shippingAddress?.phone || ""}
                onChange={(val) =>
                  setEditedOrder({
                    ...editedOrder,
                    shippingAddress: {
                      ...editedOrder.shippingAddress,
                      phone: val,
                    },
                  })
                }
              />
              <TextField
                label="Total Price"
                type="number"
                value={editedOrder.totalPrice || ""}
                onChange={(val) => setEditedOrder({ ...editedOrder, totalPrice: val })}
              />
              <TextField
                label="Currency"
                value={editedOrder.currency || ""}
                onChange={(val) => setEditedOrder({ ...editedOrder, currency: val })}
              />
            </BlockStack>
          </Modal.Section>
        </Modal>
      )}
    </Page>
  );
}


function mapOrderForEditing(order) {
  const shopify = order.shopifyOrderData || {};
  const customer = shopify.customer || {};
  const billing = shopify.billing_address || {};
  const shipping = shopify.shipping_address || {};

  return {
    ...order,
    customerName: `${customer.first_name || ""} ${customer.last_name || ""}`.trim(),
    customerEmail: shopify.email || shopify.contact_email || "",
    billingAddress: {
      address1: billing.address1 || "",
      city: billing.city || "",
      country: billing.country || "",
      zip: billing.zip || "",
    },
    shippingAddress: {
      address1: shipping.address1 || "",
      city: shipping.city || "",
      country: shipping.country || "",
      zip: shipping.zip || "",
      phone: shipping.phone || shopify.phone || "",
    },
    totalPrice: shopify.total_price || "",
    currency: shopify.currency || "",
  };
}

const generateAirwayBill = async (order) => {
  const pdf = new jsPDF();
  const shopifyData = order.shopifyOrderData || {};
  const customer = shopifyData.customer || {};
  const billingAddress = shopifyData.billing_address || {};
  const shippingAddress = shopifyData.shipping_address || {};
  const qrData = JSON.stringify({
    orderNumber: shopifyData.order_number,
    customer: `${customer.first_name} ${customer.last_name}`,
    city: billingAddress.city,
    amount: shopifyData.total_price,
    currency: shopifyData.currency,
    phone: shippingAddress.phone,
    address: shippingAddress.address1
  });

  try {
    const qrCodeDataURL = await QRCode.toDataURL(qrData, { width: 100, margin: 1 });
    pdf.setFontSize(24).text("RUSHRR COURIER", 105, 25, { align: "center" });
    pdf.setFontSize(20).text("AIRWAY BILL", 105, 55, { align: "center" });
    pdf.setFontSize(14).text(`Order #: ${shopifyData.order_number || 'N/A'}`, 20, 75);
    pdf.text(`Date: ${new Date().toLocaleDateString()}`, 20, 85);
    pdf.setFontSize(12);
    pdf.text(`Name: ${customer.first_name || ''} ${customer.last_name || ''}`, 20, 120);
    pdf.text(`Email: ${customer.email || 'N/A'}`, 20, 128);
    pdf.text(`Phone: ${shippingAddress.phone || 'N/A'}`, 20, 136);
    pdf.text(`City: ${billingAddress.city || 'N/A'}`, 20, 144);
    pdf.text(shippingAddress.address1 || 'N/A', 20, 175);
    pdf.text(`${shippingAddress.city || ''}, ${shippingAddress.country || ''}`, 20, 185);
    pdf.text(`Postal Code: ${shippingAddress.zip || 'N/A'}`, 20, 195);
    pdf.text(`Total Amount: ${shopifyData.total_price || '0.00'} ${shopifyData.currency || 'PKR'}`, 20, 235);
    pdf.text(`COD: ${order.codCollected || 'N/A'}`, 20, 242);
    pdf.addImage(qrCodeDataURL, 'PNG', 150, 120, 40, 40);
    pdf.save(`Airway-Bill-${shopifyData.order_number || order.id}.pdf`);
  } catch (error) {
    console.error('Error generating QR code:', error);
    alert('Error generating airway bill. Please try again.');
  }
};

function getAllowedOrderUpdates(original, edited) {
  const updates = {};
  if (original.customerEmail !== edited.customerEmail) updates.email = edited.customerEmail;
  if (original.currency !== edited.currency) updates.currency = edited.currency;
  if (original.totalPrice !== edited.totalPrice) updates.total_price = edited.totalPrice;

  const shipping = {};
  if (original.shippingAddress?.city !== edited.shippingAddress?.city) shipping.city = edited.shippingAddress.city;
  if (original.shippingAddress?.phone !== edited.shippingAddress?.phone) shipping.phone = edited.shippingAddress.phone;
  if (original.shippingAddress?.address1 !== edited.shippingAddress?.address1) shipping.address1 = edited.shippingAddress.address1;
  if (Object.keys(shipping).length) updates.shipping_address = shipping;

  const billing = {};
  if (original.billingAddress?.city !== edited.billingAddress?.city) billing.city = edited.billingAddress.city;
  if (original.billingAddress?.address1 !== edited.billingAddress?.address1) billing.address1 = edited.billingAddress.address1;
  if (Object.keys(billing).length) updates.billing_address = billing;

  return updates;
}

// ✅ Main SetupPage Export (Remix Route)
export default function SetupPage() {
  const { shopifyStoreName, shopifyStoreUrl } = useLoaderData();
  const [token, setToken] = useState("");
  const [isConnected, setIsConnected] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [responseMessage, setResponseMessage] = useState(null);

  useEffect(() => {
    const checkStoreConnection = async () => {
      try {
        const res = await fetch("https://backend.rushr-admin.com/api/auth/verify-shopify-store", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ shopifyStoreUrl }),
        });
        const data = await res.json();
        if (res.ok && data?.success && data.token) {
          await fetch("/api/save-token", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token: data.token }),
          });
          setToken(data.token);
          setIsConnected(true);
        }
      } catch (err) {
        console.error("Error verifying store:", err);
      } finally {
        setIsLoading(false);
      }
    };
    checkStoreConnection();
  }, [shopifyStoreUrl]);

  const handleSave = async () => {
    console.log("shopifyStoreUrl",shopifyStoreUrl);
    console.log("shopifyStoreName",shopifyStoreName);
    
    try {
      const res = await fetch("https://backend.rushr-admin.com/api/auth/verify-api-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: token, shopifyStoreUrl, shopifyStoreName }),
      });
      const data = await res.json();
      if (res.ok) {
        setIsConnected(true);
        setResponseMessage({ type: "success", content: "Connection successful!" });
      } else {
        setResponseMessage({ type: "error", content: data?.error || "Verification failed." });
      }
    } catch (err) {
      setResponseMessage({ type: "error", content: "Server error." });
    }
  };

  if (isLoading) {
    return <Page><Spinner accessibilityLabel="Loading" size="large" /></Page>;
  }

  if (isConnected) {
    return <RushrrDashboard token={token} />;
  }

  return (
    <Page title="Setup Rushrr">
      <Layout>
        <Layout.Section>
          <Card sectioned>
            <Text variant="headingMd">Connect to Rushrr</Text>
            <TextField
              label="API Token"
              value={token}
              onChange={(val) => setToken(val)}
              placeholder="Enter your token"
            />
            <Button onClick={handleSave}>Save Token</Button>
            {responseMessage && (
              <Banner status={responseMessage.type} title={responseMessage.content} />
            )}
          </Card>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
