// The party's set menu changed in the window to the park group's other birthday set, "Set Central".
S.windowMode = 'change'; S.setMenuId = S.st.otherSetMenus.find((t) => t.name === 'Set Central').id;
S.windowPic = 'p07-window-set-menu-changed-says-the-old-choices-go.png';
S.windowWhat = "The window with the set menu changed to Set Central, before Save: \"Changing the set menu removes the choices made for Birthday set menu, Central Floresta\"; the old set's choices are gone from the list";
return S.setMenuId;
