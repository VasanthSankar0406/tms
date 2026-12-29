// Finding F38: jsPDF up to 4.2.0 has known security advisories (HTML injection in
// new-window output, PDF object injection, file inclusion). The app must use a fixed
// version, and every PDF export must still produce a document. Invented data only;
// saving is replaced so no file is written.
import {
  exportDriverToPDF,
  exportRouteToPDF,
  exportStudentAttendanceToPDF,
  exportLeaveRequestsToPDF,
  exportDriverQueriesToPDF,
  exportTravellersToPDF,
  exportInternshipsToPDF,
  exportEmergencyLogsToPDF,
} from "./ReportGenerator";

jest.mock("jspdf", () => {
  const actual = jest.requireActual("jspdf");
  const Actual = actual.jsPDF || actual.default;
  const saved = [];
  class TestPDF extends Actual {
    constructor(...args) {
      super(...args);
      this.save = (name) => {
        saved.push({ name, bytes: this.output("arraybuffer").byteLength });
      };
    }
  }
  TestPDF.saved = saved;
  return { __esModule: true, default: TestPDF, jsPDF: TestPDF };
});

const { default: MockPDF } = jest.requireMock("jspdf");
const installed = jest.requireActual("jspdf/package.json").version;

const atLeast = (version, minimum) => {
  const a = version.split(".").map(Number);
  const b = minimum.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return true;
};

const driver = {
  staffcode: "TEST-D01", staffname: "Test Driver", vehicleid: "TEST-BUS-01", routename: "Test Route",
  doorno: "1", streetname: "Test Street", city: "Test City", state: "Test State", pincode: "000000", mobileno: "0000000000",
};
const route = { routeid: "TEST-R1", routename: "Test Route", city: "Test City", totalstages: 2, totaldistance: 10, stages: [{ stagename: "Stop A", arrivaltime: "08:00" }] };
const attendance = [{ rollno: "TEST-S01", name: "Test Student", routeid: "TEST-R1", present_days: 3, absent_days: 1, on_duty_days: 0, total_days: 4, status: "present", attendance_date: "2027-01-05" }];
const leave = [{ id: 1, staffcode: "TEST-D01", staffname: "Test Driver", reason: "Test", leave_date: "2027-01-05", status: "pending", submitted_at: "2027-01-01", vehicleid: "TEST-BUS-01" }];
const queries = [{ id: 1, staffcode: "TEST-D01", staffname: "Test Driver", query_text: "Test query", status: "pending", submitted_at: "2027-01-01", vehicleid: "TEST-BUS-01" }];
const travellers = [{ rollno: "TEST-S01", name: "Test Student", department: "TEST", year: 1, routeid: "TEST-R1", stagename: "Stop A", phoneno: "0000000000", email: "student@example.test" }];
const internships = [{ rollno: "TEST-S01", name: "Test Student", type: "Internship", company: "Test Company", from_date: "2027-01-05", to_date: "2027-01-10", routeid: "TEST-R1", status: "Active" }];
const alerts = [{ id: 1, request_id: "TEST-A1", driver_id: "TEST-D01", driver_name: "Test Driver", vehicle_id: "TEST-BUS-01", route_id: "TEST-R1", reason: "Test", status: "Resolved", created_at: "2027-01-05T08:00:00Z" }];

test("installed jsPDF is outside the advisory range (<= 4.2.0)", () => {
  expect(atLeast(installed, "4.2.1")).toBe(true);
});

test.each([
  ["driver", () => exportDriverToPDF(driver)],
  ["route", () => exportRouteToPDF(route)],
  ["student attendance", () => exportStudentAttendanceToPDF(attendance, "2027-01-01", "2027-01-31")],
  ["leave requests", () => exportLeaveRequestsToPDF(leave)],
  ["driver queries", () => exportDriverQueriesToPDF(queries)],
  ["travellers", () => exportTravellersToPDF(travellers)],
  ["internships", () => exportInternshipsToPDF(internships)],
  ["emergency logs", () => exportEmergencyLogsToPDF(alerts)],
])("%s export produces a PDF", (_name, run) => {
  MockPDF.saved.length = 0;
  run();
  expect(MockPDF.saved).toHaveLength(1);
  expect(MockPDF.saved[0].name).toMatch(/\.pdf$/);
  expect(MockPDF.saved[0].bytes).toBeGreaterThan(500);
});
