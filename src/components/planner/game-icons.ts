// Bungie's own white silhouettes, from the "Gunsmith Order" bounties in
// DestinyInventoryItemDefinition. Each image is 96 px with a faint framed
// backdrop, which .type-icon crops and hides. Keyed by the item type name.
const icons = "/common/destiny2_content/icons/";
export const weaponIcons: Record<string, string> = {
  "Auto Rifle": icons + "4233901b04fd524757000e1f889e845e.png",
  "Combat Bow": icons + "1b5cad209986b24e6bf832ef454900bc.png",
  "Fusion Rifle": icons + "4ad2d8d2f0250d16a338f8e8aab25b59.png",
  Glaive: icons + "a10f4362ece67050f07e2d3acf163afe.png",
  "Grenade Launcher": icons + "3a99807b40a73d8d5086e1fbdf94aec2.png",
  "Hand Cannon": icons + "f93c0851adde78b7c1726ded6c7d7c79.png",
  "Linear Fusion Rifle": icons + "d10b9c28af17e523351ccd35a4eac59f.png",
  "Machine Gun": icons + "0012660110dae7c0b5a8a7c642e07205.png",
  "Pulse Rifle": icons + "911073292d33670692e0686737820d37.png",
  "Rocket Launcher": icons + "b586a241ea6756c34aac5442b815694d.png",
  "Scout Rifle": icons + "803f68a7ccbac6b1f005e749afaa97ce.png",
  Shotgun: icons + "43f06a26f1324534b88c6d7e9f05030f.png",
  Sidearm: icons + "3fefc8665894edda9c529801e8495ded.png",
  "Sniper Rifle": icons + "07d164c264cca942666b048d2aae1628.png",
  "Submachine Gun": icons + "16ecfb4719c4d52ceb6abc5fb6a26068.png",
  Sword: icons + "fd2ab299fe25b09697aaa7d46f2ed540.png",
  "Trace Rifle": icons + "19c9d791d0287716ab9af662d7d4384b.png",
};
export const ammoIcons: Record<string, string> = {
  Primary: icons + "e9b7d95e05dd96633f377f07abd50c17.png",
  Special: icons + "b7c4c05617a0642dc409ddea611c69a8.png",
  Heavy: icons + "92f791a4e9fa0be239fd172f95e63575.png",
};
