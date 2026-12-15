import { describe, expect, it } from "vitest";
import { isPrivateAddress } from "./checks";

describe("isPrivateAddress", () => {
  it("blocks private and metadata ranges", () => {
    for (const ip of ["10.0.0.1", "127.0.0.1", "169.254.169.254", "172.16.5.4", "192.168.1.1", "::1", "fd00::1", "::ffff:10.1.1.1", "100.64.0.1"]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
  });
  it("allows public addresses", () => {
    for (const ip of ["8.8.8.8", "142.250.72.14", "2606:4700::1111", "172.32.0.1"]) {
      expect(isPrivateAddress(ip), ip).toBe(false);
    }
  });
});
