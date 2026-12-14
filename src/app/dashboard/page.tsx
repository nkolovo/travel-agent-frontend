"use client"

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { jwtDecode } from "jwt-decode";
import { Itinerary } from "../itinerary/types/types";
import ItemModal from "../itinerary/itemModal";
import SupplierModal from "./supplierModal";
import { CurrentUser, authHeaders, fetchCurrentUser, isManager, normalizeRole } from "../lib/roles";

interface DecodedToken {
  sub: string;
  role: string;
  fullName: string;
  email: string;
  phoneNumber: string;
}

const columnMapping: Record<string, keyof Itinerary | "profit" | "profitPercentage"> = {
  "Agent": "agent",
  "Date of Creation": "createdDate",
  "Date Sold": "dateSold",
  "Reservation Number": "reservationNumber",
  "Lead Name": "leadName",
  "Number of Travelers": "numTravelers",
  "Arrival Date": "arrivalDate",
  "Departure Date": "departureDate",
  "Trip Price": "tripPrice",
  "Net Price": "netPrice",
  "Profit": "profit",
  "Profit %": "profitPercentage",
  "Status": "status",
  "Travel Docs Sent": "docsSent",
};

const STATUS_OPTIONS = ["Active", "Sold", "Completed", "Cancelled", "Archived", "Template"];
const DEFAULT_STATUS = "Active";

// Older names the backend renames at startup; mapped here too so nothing old ever shows.
const RENAMED_STATUSES: Record<string, string> = {
  Proposal: "Active",
  Canceled: "Cancelled",
};

const normalizeStatus = (status?: string | null) =>
  !status || !status.trim() ? DEFAULT_STATUS : RENAMED_STATUSES[status] ?? status;

const STATUS_STYLES: Record<string, string> = {
  Active: "bg-amber-100 text-amber-800 border-amber-200",
  Sold: "bg-green-100 text-green-800 border-green-200",
  Completed: "bg-teal-100 text-teal-800 border-teal-200",
  Cancelled: "bg-red-100 text-red-800 border-red-200",
  Archived: "bg-gray-200 text-gray-700 border-gray-300",
  Template: "bg-purple-100 text-purple-800 border-purple-200",
};

// Header cells stay pinned while the itinerary table scrolls. Collapsed borders don't travel
// with sticky cells, so the lines are drawn with inset shadows instead, and the cells sit 1px
// higher so no row text peeks through the collapsed top border.
const stickyHeaderCell =
  "sticky -top-px z-10 p-2 border text-sm bg-gray-200 shadow-[inset_0_-1px_0_#d1d5db,inset_0_1px_0_#d1d5db]";

export default function Dashboard() {
  const [itineraries, setItineraries] = useState<Itinerary[]>([]);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [userRole, setUserRole] = useState<string>("");
  const [username, setUsername] = useState<string>("");
  // Accounts an itinerary can be reassigned to (only loaded for managers)
  const [planners, setPlanners] = useState<CurrentUser[]>([]);
  const canManage = isManager(userRole);
  const [filters, setFilters] = useState({
    reservationNumber: "",
    leadName: ""
  });
  const [sortColumn, setSortColumn] = useState<string>("");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [newItinerary, setNewItinerary] = useState({
    agent: "", // Autofilled from logged-in user
    createdDate: new Date().toISOString().split("T")[0], // Today's date
    editedDate: new Date().toISOString().replace("T", " ").replace("Z", "").split(".")[0], // Today's date
    reservationNumber: "", // To be fetched from the database
    leadName: "",
    numTravelers: 0
  });

  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [isSupplierModalOpen, setIsSupplierModalOpen] = useState(false);
  const [showSuccessToast, setShowSuccessToast] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");

  const router = useRouter();

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push('/login');
    } else {
      setIsAuthenticated(true);
      try {
        const decoded: DecodedToken = jwtDecode(token);
        setNewItinerary((prev) => ({ ...prev, agent: decoded.sub })); // Autofill agent
        setUserRole(normalizeRole(decoded.role)); // Role from the token, until /me answers
        setUsername(decoded.sub || ""); // Set username

      } catch (error) {
        console.error("Invalid token:", error);
      }
    }
    if (token) {
      fetchItineraries();

      // The role in the token can be out of date (it's set at sign-in), so ask for the current one
      fetchCurrentUser().then((me) => {
        if (!me) return;
        setUserRole(normalizeRole(me.role));
        if (isManager(me.role)) fetchPlanners();
      });

      fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/itineraries/latest-reservation`, {
        method: "GET",
        headers: {
          "Authorization": `Bearer ${localStorage.getItem("token")}`,
          "Content-Type": "application/json",
        },
      })
        .then((res) => res.text())  // Use `.text()` to handle plain text
        .then((resNum) => {
          setNewItinerary((prev) => ({ ...prev, reservationNumber: resNum }));
        })
        .catch((err) => console.error("Error fetching reservation number:", err));
    }
  }, [router]);

  const fetchItineraries = async () => {
    let url = `${process.env.NEXT_PUBLIC_API_URL}/api/itineraries`;

    // Add filters if they exist
    if (filters.reservationNumber || filters.leadName) {
      url += `?${new URLSearchParams(Object.entries(filters).filter(([, v]) => v?.trim())).toString()}`;
    }

    fetch(url, {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${localStorage.getItem("token")}`,
        "Content-Type": "application/json",
      },
    })
      .then((res) => res.json())
      .then((data) => {
        setItineraries(data);
      })
      .catch((err) => console.error("Error fetching itineraries:", err));
  };

  const fetchPlanners = async () => {
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/users`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`Request error: ${res.status}`);
      const users: CurrentUser[] = await res.json();
      setPlanners(users.filter((u) => u.active));
    } catch (error) {
      console.error("Error fetching planners:", error);
    }
  };

  const handleReassign = async (itinerary: Itinerary, newAgent: string) => {
    if (!itinerary.id || newAgent === itinerary.agent) return;
    const previous = itinerary.agent;
    setItineraries((prev) => prev.map((it) => (it.id === itinerary.id ? { ...it, agent: newAgent } : it)));
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/itineraries/${itinerary.id}/planner`, {
        method: "PATCH",
        headers: authHeaders(),
        body: JSON.stringify({ username: newAgent }),
      });
      if (!res.ok) throw new Error(`Request error: ${res.status}`);
      flashToast(`Itinerary ${itinerary.reservationNumber} reassigned to ${newAgent}`);
    } catch (error) {
      console.error("Error reassigning itinerary:", error);
      setItineraries((prev) => prev.map((it) => (it.id === itinerary.id ? { ...it, agent: previous } : it)));
      window.alert("Couldn't reassign that itinerary. Please try again.");
    }
  };

  const flashToast = (message: string) => {
    setSuccessMessage(message);
    setShowSuccessToast(true);
    setTimeout(() => setShowSuccessToast(false), 3000);
  };

  // Optimistically update one field on the dashboard, then save it; roll back if the save fails.
  const saveDashboardField = async (
    itinerary: Itinerary,
    field: "status" | "docsSent",
    value: string | boolean,
    path: string,
  ) => {
    const previous = itinerary[field];
    setItineraries((prev) => prev.map((it) => (it.id === itinerary.id ? { ...it, [field]: value } : it)));
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/itineraries/${itinerary.id}/${path}`, {
        method: "PATCH",
        headers: {
          "Authorization": `Bearer ${localStorage.getItem("token")}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ [field]: value }),
      });
      if (!res.ok) throw new Error(`Request error: ${res.status}`);
    } catch (error) {
      console.error(`Error updating ${field}:`, error);
      setItineraries((prev) => prev.map((it) => (it.id === itinerary.id ? { ...it, [field]: previous } : it)));
      window.alert("Couldn't save that change. Please try again.");
    }
  };

  const handleStatusChange = (itinerary: Itinerary, status: string) => {
    saveDashboardField(itinerary, "status", status, "status");
  };

  const handleToggleDocsSent = (itinerary: Itinerary) => {
    const next = !itinerary.docsSent;
    saveDashboardField(itinerary, "docsSent", next, "docs-sent");
    flashToast(`Travel docs marked as ${next ? "sent" : "not sent"}`);
  };

  const handleSort = (column: keyof Itinerary | "profit" | "profitPercentage") => {
    const order = sortColumn === column && sortOrder === "asc" ? "desc" : "asc";

    setSortColumn(column);
    setSortOrder(order);

    setItineraries([...itineraries].sort((a, b) => {
      let valueA: any;
      let valueB: any;

      // Handle profit column specially
      if (column === "profit") {
        valueA = (a.tripPrice || 0) - (a.netPrice || 0);
        valueB = (b.tripPrice || 0) - (b.netPrice || 0);
        return order === "asc" ? valueA - valueB : valueB - valueA;
      }

      // Handle profit percentage column specially
      if (column === "profitPercentage") {
        const profitA = (a.tripPrice || 0) - (a.netPrice || 0);
        const profitB = (b.tripPrice || 0) - (b.netPrice || 0);
        valueA = a.tripPrice ? (profitA / a.tripPrice) * 100 : 0;
        valueB = b.tripPrice ? (profitB / b.tripPrice) * 100 : 0;
        return order === "asc" ? valueA - valueB : valueB - valueA;
      }

      valueA = a[column];
      valueB = b[column];

      if (typeof valueA === "string" && typeof valueB === "string") {
        return order === "asc" ? valueA.localeCompare(valueB) : valueB.localeCompare(valueA);
      }

      if (typeof valueA === "number" && typeof valueB === "number") {
        return order === "asc" ? valueA - valueB : valueB - valueA;
      }

      if (typeof valueA === "boolean" && typeof valueB === "boolean") {
        return order === "asc" ? Number(valueA) - Number(valueB) : Number(valueB) - Number(valueA);
      }

      // Handle null/undefined values (move them to the end)
      if (valueA == null) return 1;
      if (valueB == null) return -1;

      return 0;
    }));
  };

  const handleFilterChange = (e: { target: { name: any; value: any; }; }) => {
    setFilters({ ...filters, [e.target.name]: e.target.value });
  };

  const handleFilterResults = async () => {
    fetchItineraries();
  }

  const handleKeyDownFilter = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && (filters.reservationNumber.length === 8 || (filters.leadName && filters.reservationNumber.length === 0) || (filters.reservationNumber.length === 0 && filters.leadName) || (!filters.reservationNumber && !filters.leadName)))
      handleFilterResults();
  }

  const handleNewItineraryChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setNewItinerary((prev) => ({
      ...prev,
      [e.target.name]: e.target.value,
    }));
  };

  const isLeadNameValid = (leadName: string): boolean => {
    return leadName.trim().includes('/');
  };

  const handleAddItinerary = async () => {
    if (!newItinerary.leadName.trim() || !newItinerary.numTravelers) {
      window.alert("Please enter the Lead Name and Number of Travelers.");
      return;
    }

    const itinerary: Itinerary = {
      agent: newItinerary.agent,
      createdDate: newItinerary.createdDate,
      editedDate: newItinerary.editedDate,
      reservationNumber: newItinerary.reservationNumber,
      leadName: newItinerary.leadName,
      numTravelers: newItinerary.numTravelers,
      tripPrice: 0,
      netPrice: 0,
      status: DEFAULT_STATUS,
      client: newItinerary.leadName,
    };

    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/itineraries/create`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${localStorage.getItem('token')}`
      },
      body: JSON.stringify(itinerary),
    });

    if (response.ok) {
      const result = await response.json();
      const itineraryId = result.id;
      const queryString = new URLSearchParams({
        agent: newItinerary.agent,
        createdDate: newItinerary.createdDate,
        reservationNumber: newItinerary.reservationNumber,
        leadName: newItinerary.leadName,
        numTravelers: newItinerary.numTravelers.toString(),
      }).toString();

      router.push(`/itinerary/${itineraryId}?${queryString}`);
    } else {
      console.error("Error creating itinerary");
    }
  };

  const handleKeyDownItinerary = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && (newItinerary.leadName && isLeadNameValid(newItinerary.leadName) && newItinerary.numTravelers))
      handleAddItinerary();
  }

  const handleEditItinerary = (itinerary: Itinerary) => {
    const queryString = new URLSearchParams({
      agent: itinerary.agent,
      createdDate: itinerary.createdDate,
      reservationNumber: itinerary.reservationNumber,
      leadName: itinerary.leadName,
      numTravelers: itinerary.numTravelers.toString(),
    }).toString();
    router.push(`/itinerary/${itinerary.id}?${queryString}`);
  }

  // Sign-in is a JWT kept in the browser. Logging out asks the backend to revoke it (so a copy
  // of it stops working too), then forgets it and the planner's cached details. The local
  // logout happens even if the backend can't be reached.
  const handleLogout = async () => {
    const token = localStorage.getItem("token");
    if (token) {
      try {
        await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/auth/logout`, {
          method: "POST",
          headers: { "Authorization": `Bearer ${token}` },
        });
      } catch (error) {
        console.error("Logout request failed", error);
      }
    }
    ["token", "agentName", "agentEmail", "agentPhone"].forEach((key) => localStorage.removeItem(key));
    router.replace("/login");
  };

  const [copyingId, setCopyingId] = useState<number | null>(null);

  const handleCopyItinerary = async (itinerary: Itinerary, e: React.MouseEvent) => {
    e.stopPropagation(); // Prevent row click
    if (!itinerary.id || copyingId !== null) return;

    setCopyingId(itinerary.id);
    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/itineraries/${itinerary.id}/copy`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${localStorage.getItem('token')}`,
        },
      });

      if (!response.ok) {
        window.alert("Failed to copy itinerary. Please try again.");
        return;
      }

      // Open the new copy so the planner can change hotels, dates, etc.
      const copy: Itinerary = await response.json();
      handleEditItinerary(copy);
    } catch (error) {
      console.error("Error copying itinerary:", error);
      window.alert("Failed to copy itinerary. Please try again.");
    } finally {
      setCopyingId(null);
    }
  }

  const handleDeleteItinerary = async (itinerary: Itinerary, e: React.MouseEvent) => {
    e.stopPropagation(); // Prevent row click
    if (!window.confirm(`Are you sure you want to delete itinerary ${itinerary.reservationNumber}? This action cannot be undone.`)) {
      return;
    }

    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/itineraries/delete/${itinerary.id}`, {
        method: "DELETE",
        headers: {
          "Authorization": `Bearer ${localStorage.getItem('token')}`,
        },
      });

      if (response.ok) {
        setItineraries(itineraries.filter(i => i.id !== itinerary.id));
        setSuccessMessage("Itinerary deleted successfully");
        setShowSuccessToast(true);
        setTimeout(() => setShowSuccessToast(false), 3000);
      } else {
        window.alert("Failed to delete itinerary. Please try again.");
      }
    } catch (error) {
      console.error("Error deleting itinerary:", error);
      window.alert("Failed to delete itinerary. Please try again.");
    }
  }

  const openItemModal = () => {
    setIsItemModalOpen(true);
  }

  const openSupplierModal = () => {
    setIsSupplierModalOpen(true);
  }

  // The modals pass back the saved record only after the backend confirmed the save;
  // closing them with Close or X passes nothing, so no toast is shown.
  const closeItemModal = (savedItem?: unknown) => {
    setIsItemModalOpen(false);
    if (savedItem) flashToast("Item saved successfully");
  };

  const closeSupplierModal = (savedSupplier?: unknown) => {
    setIsSupplierModalOpen(false);
    if (savedSupplier) flashToast("Supplier saved successfully");
  };

  // Planners also see everyone's Templates (to copy them), but their numbers only count their own trips
  const summaryItineraries = canManage
    ? itineraries
    : itineraries.filter((it) => it.agent?.toLowerCase() === username.toLowerCase());

  return (
    // The page is a full-viewport scroll area so the itinerary table can take
    // whatever height is left under the controls (see the table wrapper below).
    <div className="h-dvh overflow-y-auto">
      {isAuthenticated ? (
        <div className="container mx-auto p-8 min-h-full flex flex-col">
          <h1 className="text-center text-3xl sm:text-4xl font-semibold text-gray-900 tracking-tight mb-6">Dashboard</h1>
          <div className="flex justify-left gap-3 mb-8">
            <button className="bg-blue-500 text-white px-4 py-2 rounded shadow hover:bg-blue-600" onClick={() => openItemModal()}>Add Item</button>
            <button className="bg-emerald-500 text-white px-4 py-2 rounded shadow hover:bg-emerald-600" onClick={() => openSupplierModal()}>Add/Edit Supplier</button>
            {canManage && (
              <button className="bg-gray-700 text-white px-4 py-2 rounded shadow hover:bg-gray-800" onClick={() => router.push("/team")}>Team</button>
            )}
            <button className="ml-auto bg-red-600 text-white px-4 py-2 rounded shadow hover:bg-red-700" onClick={handleLogout}>Log Out</button>
            {/* Render the modal */}
            {isItemModalOpen && <ItemModal isOpen={isItemModalOpen} closeModalItem={closeItemModal} />}
            {/* Render the modal */}
            {isSupplierModalOpen && <SupplierModal isOpen={isSupplierModalOpen} closeModalSupplier={closeSupplierModal} canEditExisting={canManage} />}
          </div>
          <div className="flex flex-wrap sm:space-y-4 md:space-y-4 justify-between items-center mb-6 p-4 bg-gray-100 rounded-lg shadow-md overflow-x-auto">
            <div className="flex space-x-4">
              <input type="text" id="agent" name="agent" value={newItinerary.agent} readOnly className="p-2 border rounded bg-gray-200" />
              <input type="text" id="createdDate" name="createdDate" value={new Date(newItinerary.createdDate).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })} readOnly className="p-2 border rounded bg-gray-200" />
              <input type="text" id="reservationNumber" name="reservationNumber" value={newItinerary.reservationNumber} readOnly className="p-2 border rounded bg-gray-200" />
              <div className="flex flex-col">
                <input type="text" id="leadName" name="leadName" placeholder="Lead Name" value={newItinerary.leadName} onKeyDown={handleKeyDownItinerary} onChange={handleNewItineraryChange} className="p-2 border rounded" />
                <span className={`text-xs mt-1 ${newItinerary.leadName && !isLeadNameValid(newItinerary.leadName) ? 'text-red-600 font-semibold' : 'text-gray-500'}`}>Last / First, Middle</span>
              </div>
              <div className="flex flex-col">
                <input type="number" id="numTravelers" name="numTravelers" placeholder="Number of Adults" value={newItinerary.numTravelers} onKeyDown={handleKeyDownItinerary} onChange={handleNewItineraryChange} min="1" className="p-2 border rounded" />
                <span className="text-xs text-gray-500 mt-1">Number of Travelers</span>
              </div>
            </div>
            <button className={`text-white px-4 py-2 rounded ${newItinerary.leadName && isLeadNameValid(newItinerary.leadName) && newItinerary.numTravelers > 0 ? "bg-blue-500 hover:bg-blue-600" : "bg-gray-400 cursor-not-allowed"}`} disabled={!newItinerary.leadName || !isLeadNameValid(newItinerary.leadName) || !newItinerary.numTravelers} onClick={handleAddItinerary}>Add Itinerary</button>
          </div>

          <div className="mt-10 flex justify-between items-center mb-6 p-4 bg-gray-100 rounded-lg shadow-md">
            <div className="flex space x-4">
              <div className="flex space-x-4">
                <label htmlFor="leadName" className="block text-grey-600 self-center">Search By:</label>
                <input type="text" id="reservationNumber" name="reservationNumber" placeholder="Reservation Number" value={filters.reservationNumber} onKeyDown={handleKeyDownFilter} onChange={handleFilterChange} className="p-2 border rounded" />
                <input type="text" id="leadName" name="leadName" placeholder="Lead Name" value={filters.leadName} onKeyDown={handleKeyDownFilter} onChange={handleFilterChange} className="p-2 border rounded" />
                <button className={`bg-blue-500 text-white px-4 py-2 rounded ${filters.reservationNumber.length === 8 || (filters.leadName && filters.reservationNumber.length === 0) || (filters.reservationNumber.length === 0 && filters.leadName) || (!filters.reservationNumber && !filters.leadName) ? "bg-blue-500 text-white" : "bg-gray-400 cursor-not-allowed"}`} onClick={handleFilterResults}>Search</button>
              </div>
            </div>
          </div>

          {/* Profit Summary Section */}
          <div className="mt-6 mb-6 p-4 border bg-gradient-to-r from-emerald-50 to-green-50 border-emerald-200 rounded-lg shadow-md">
            <h2 className="text-lg font-semibold text-gray-800 mb-3">💰 Profit Summary{!canManage && <span className="text-sm font-normal text-gray-600"> (your itineraries)</span>}</h2>
            <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
              {/* Total Trip Price */}
              <div className="bg-white p-3 rounded-lg shadow">
                <p className="text-xs text-gray-600 mb-1">Total Trip Price</p>
                <p className="text-xl font-bold text-gray-700">
                  €{summaryItineraries.reduce((sum, it) => sum + (it.tripPrice || 0), 0).toLocaleString()}
                </p>
              </div>

              {/* Total Net Cost */}
              <div className="bg-white p-3 rounded-lg shadow">
                <p className="text-xs text-gray-600 mb-1">Total Net Cost</p>
                <p className="text-xl font-bold text-orange-600">
                  €{summaryItineraries.reduce((sum, it) => sum + (it.netPrice || 0), 0).toLocaleString()}
                </p>
              </div>

              {/* Total Profit */}
              <div className="bg-white p-3 rounded-lg shadow">
                <p className="text-xs text-gray-600 mb-1">Total Profit</p>
                <p className="text-xl font-bold text-green-600">
                  €{summaryItineraries.reduce((sum, it) => sum + ((it.tripPrice || 0) - (it.netPrice || 0)), 0).toLocaleString()}
                </p>
              </div>

              {/* Average Profit */}
              <div className="bg-white p-3 rounded-lg shadow">
                <p className="text-xs text-gray-600 mb-1">Average Profit</p>
                <p className="text-xl font-bold text-blue-600">
                  €{summaryItineraries.length > 0
                    ? (summaryItineraries.reduce((sum, it) => sum + ((it.tripPrice || 0) - (it.netPrice || 0)), 0) / summaryItineraries.length).toLocaleString(undefined, { maximumFractionDigits: 0 })
                    : '0'}
                </p>
              </div>

              {/* Average Profit % */}
              <div className="bg-white p-3 rounded-lg shadow">
                <p className="text-xs text-gray-600 mb-1">Average Profit %</p>
                <p className="text-xl font-bold text-purple-600">
                  {summaryItineraries.length > 0
                    ? parseFloat((summaryItineraries.reduce((sum, it) => {
                      const profit = (it.tripPrice || 0) - (it.netPrice || 0);
                      const percentage = it.tripPrice ? (profit / it.tripPrice) * 100 : 0;
                      return sum + percentage;
                    }, 0) / summaryItineraries.length).toFixed(1))
                    : '0'}%
                </p>
              </div>
            </div>
          </div>

          {/* The itinerary table scrolls inside its own area instead of growing the page.
              Tall screens (1050px+ viewport height, e.g. 1440p monitors, portrait tablets): it fills
              the space left under the controls, so the page itself doesn't scroll.
              Shorter screens (laptops, 1080p monitors, landscape tablets) don't have room for that,
              so it is capped at the viewport height: scroll the page past the controls and the
              table takes over the screen, with its rows scrolling inside it.
              Short lists keep their natural height, and narrow screens scroll the table sideways
              instead of squeezing the 15 columns. */}
          <div className="overflow-auto max-h-[calc(100dvh-4rem)] [@media(min-height:1050px)]:max-h-none [@media(min-height:1050px)]:flex-[1_1_0] [@media(min-height:1050px)]:min-h-[20rem]">
          <table className="w-full min-w-[1100px] border-collapse border border-gray-300 shadow-md">
            <thead className="bg-gray-200">
              <tr>
                {Object.keys(columnMapping).map((col) => (
                  <th
                    key={col}
                    className={stickyHeaderCell + " cursor-pointer"}
                    onClick={() => handleSort(columnMapping[col])}
                  >
                    {col} {sortColumn === columnMapping[col] ? (sortOrder === "asc" ? "▲" : "▼") : ""}
                  </th>
                ))}
                <th className={stickyHeaderCell}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {itineraries.map((itinerary) => {
                // Planners see other planners' Templates (in countries they cover) only to copy them
                const isOwn = canManage || itinerary.agent?.toLowerCase() === username.toLowerCase();
                return (
                <tr
                  key={itinerary.id}
                  onClick={() => isOwn && handleEditItinerary(itinerary)}
                  title={isOwn ? undefined : "A shared template from another planner. Use Copy to start your own."}
                  className={isOwn ? "hover:bg-gray-100 cursor-pointer" : "bg-purple-50/40"}
                >
                  {Object.keys(columnMapping).map((col) => {
                    const property = columnMapping[col as keyof typeof columnMapping]; // Get the Itinerary property
                    let value: any;

                    // Managers can hand an itinerary to another planner from here
                    if (property === "agent" && canManage && planners.length > 0) {
                      const options = planners.some((p) => p.username === itinerary.agent)
                        ? planners
                        : [{ username: itinerary.agent } as CurrentUser, ...planners];
                      return (
                        <td key={col} className="p-2 border text-sm" onClick={(e) => e.stopPropagation()}>
                          <select
                            value={itinerary.agent}
                            onChange={(e) => handleReassign(itinerary, e.target.value)}
                            aria-label="Planner"
                            className="px-2 py-1 rounded border border-gray-300 bg-white text-sm cursor-pointer"
                          >
                            {options.map((p) => (
                              <option key={p.username} value={p.username}>{p.fullName || p.username}</option>
                            ))}
                          </select>
                        </td>
                      );
                    }

                    // Handle calculated Profit column
                    if (property === "profit") {
                      const tripPrice = itinerary.tripPrice || 0;
                      const netPrice = itinerary.netPrice || 0;
                      const profit = tripPrice - netPrice;
                      value = `€${profit.toLocaleString()}`;
                      return <td key={col} className="p-2 border text-sm">{value}</td>;
                    }

                    // Handle calculated Profit Percentage column
                    if (property === "profitPercentage") {
                      const tripPrice = itinerary.tripPrice || 0;
                      const netPrice = itinerary.netPrice || 0;
                      const profit = tripPrice - netPrice;
                      const percentage = tripPrice ? parseFloat(((profit / tripPrice) * 100).toFixed(2)) : 0.0;
                      value = `${percentage}%`;
                      return <td key={col} className="p-2 border text-sm">{value}</td>;
                    }

                    value = itinerary[property as keyof Itinerary]; // Get the value from the itinerary object

                    // Format values properly
                    if (property === "createdDate" || property === "editedDate" || property === "arrivalDate" || property === "departureDate") {
                      value = value ? new Date(value as string).toLocaleDateString('en-US', {
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric'
                      }) : "N/A";
                    }
                    if (property === "tripPrice") {
                      value = value ? `€${value.toLocaleString()}` : "N/A";
                    } if (property === "netPrice") {
                      value = value ? `€${value.toLocaleString()}` : "N/A";
                    } else if (property === "docsSent") {
                      const sent = Boolean(value);
                      if (!isOwn) {
                        return <td key={col} className="p-2 border text-sm text-center">{sent ? "✓" : "✗"}</td>;
                      }
                      return (
                        <td key={col} className="p-2 border text-sm text-center" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => handleToggleDocsSent(itinerary)}
                            title={sent ? "Travel docs sent. Click to mark as not sent." : "Travel docs not sent. Click to mark as sent."}
                            aria-label={sent ? "Travel docs sent" : "Travel docs not sent"}
                            className={`inline-flex items-center justify-center w-8 h-8 rounded-full text-lg font-bold transition duration-150 ${sent ? "bg-green-100 text-green-600 hover:bg-green-200" : "bg-red-100 text-red-600 hover:bg-red-200"}`}
                          >
                            {sent ? "✓" : "✗"}
                          </button>
                        </td>
                      );
                    } else if (property === "status") {
                      const status = normalizeStatus(value as string);
                      if (!isOwn) {
                        return (
                          <td key={col} className="p-2 border text-sm text-center">
                            <span className={`px-2 py-1 rounded-full border text-xs font-semibold ${STATUS_STYLES[status] ?? ""}`}>{status}</span>
                          </td>
                        );
                      }
                      // Keep any older status value visible even if it isn't in the current list
                      const options = STATUS_OPTIONS.includes(status) ? STATUS_OPTIONS : [status, ...STATUS_OPTIONS];
                      return (
                        <td key={col} className="p-2 border text-sm text-center" onClick={(e) => e.stopPropagation()}>
                          <select
                            value={status}
                            onChange={(e) => handleStatusChange(itinerary, e.target.value)}
                            aria-label="Status"
                            className={`px-2 py-1 rounded-full border text-xs font-semibold cursor-pointer ${STATUS_STYLES[status] ?? "bg-white text-gray-800 border-gray-300"}`}
                          >
                            {options.map((opt) => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                          </select>
                        </td>
                      );
                    } else {
                      value = value ?? "N/A";
                    }

                    return <td key={col} className="p-2 border text-sm">{value.toString()}</td>;
                  })}
                  <td className="p-2 border text-sm text-center whitespace-nowrap">
                    <button
                      onClick={(e) => handleCopyItinerary(itinerary, e)}
                      disabled={copyingId !== null}
                      className="text-blue-600 hover:text-blue-800 transition duration-150 text-sm font-semibold disabled:text-gray-400 disabled:cursor-wait"
                      title="Copy itinerary"
                    >
                      {copyingId === itinerary.id ? "Copying…" : "Copy"}
                    </button>
                    {isOwn && (
                      <button
                        onClick={(e) => handleDeleteItinerary(itinerary, e)}
                        className="ml-3 text-red-600 hover:text-red-800 transition duration-150 text-lg font-bold"
                        title="Delete itinerary"
                      >
                        ×
                      </button>
                    )}
                  </td>
                </tr>
                );
              })}
            </tbody>

          </table>
          </div>
        </div>
      ) : (
        <p>Redirecting...</p>
      )}
      {showSuccessToast && (
        <div className="toast-notification">
          <span>✓ {successMessage}</span>
        </div>
      )}
    </div>
  );
}
