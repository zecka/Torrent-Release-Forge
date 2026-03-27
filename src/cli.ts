#!/usr/bin/env tsx

import inquirer from "inquirer";

async function main() {
  const { action } = await inquirer.prompt([
    {
      type: "list",
      name: "action",
      message: "Choose an action",
      choices: ["Create a torrent", "Exit"],
    },
  ]);

  if (action === "Create a torrent") {
    const { run } = await import("./create-torrent.js");
    await run();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
