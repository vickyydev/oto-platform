# SCRUM-1171 staging proof

East and West used independent reception sessions for the same scoped test user and separate customer screens. East selected a strap when the branch held 19. A fixture adjustment then left one unit in the branch before West selected it. Both cashiers pressed Record cash together. East issued XSE-000001 for ฿120 and printed one simulated receipt. West received a stock refusal, recorded no tender and generated no receipt or print job. The guest saw “Please wait for the cashier before paying.”

West pressed Back and stayed in the same basket. The shelf tile showed **Out of stock**, its add control and the basket’s plus button were disabled, and the cashier could remove the retained line. The branch finished with zero units. The fixture restored the 18 units temporarily withheld, signed out both cashiers and revoked both customer-display pairings. Both stations had seven simulated device routes. No bank or park printer was used.

The API and POS web served `c88c9156e6b01cb9d6b16397f3f367d648d615db` for this test. Jira readback confirmed Deployed, comment 15798 and the attached screenshot. [Staging screenshot](last-unit-returned-basket.png) · [Native result](staging-result.json) · [Render release](release.json) · [Stock and session cleanup](native-cleanup.json) · [Jira readback](jira.json)
