/**
 * MCP Relay — Offline Vector Icon Engine (Zero external font dependencies)
 * Automatically converts <span class="material-symbols-outlined">icon_name</span>
 * into crisp 1.5px-stroke inline SVG icons so the workbench looks razor-sharp
 * even completely offline without Google Fonts access.
 */
(function () {
  'use strict';

  var SVG_PATHS = {
    hub: '<circle cx="12" cy="12" r="2.6"/><circle cx="5.5" cy="6.5" r="1.8"/><circle cx="18.5" cy="6.5" r="1.8"/><circle cx="12" cy="19.5" r="1.8"/><path d="M7 7.8l2.9 2.5M17 7.8l-2.9 2.5M12 14.6v3.1"/>',
    deployed_code: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>',
    dns: '<rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><circle cx="7" cy="7" r="0.9" fill="currentColor" stroke="none"/><circle cx="7" cy="17" r="0.9" fill="currentColor" stroke="none"/><path d="M11 7h6M11 17h6"/>',
    extension: '<path d="M14.5 4a2 2 0 1 1 0 4H17v3.5a2 2 0 1 1 0 4V19h-4a2 2 0 1 0-4 0H5v-4a2 2 0 1 0 0-4V8h3.5a2 2 0 1 1 4 0"/>',
    extension_off: '<path d="M4 4l16 16"/><path d="M14.5 4a2 2 0 1 1 0 4H17v3.5M17 17v2h-4a2 2 0 1 0-4 0H5v-4a2 2 0 1 0 0-4V8h3"/>',
    tune: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9M4 12h6M14 12h6"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/><circle cx="12" cy="12" r="2"/>',
    dock_to_right: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
    dock_to_left: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
    expand_more: '<path d="M6 9l6 6 6-6"/>',
    expand_less: '<path d="M18 15l-6-6-6 6"/>',
    keyboard_arrow_down: '<path d="M6 9l6 6 6-6"/>',
    keyboard_arrow_up: '<path d="M18 15l-6-6-6 6"/>',
    chevron_right: '<path d="M9 6l6 6-6 6"/>',
    chevron_left: '<path d="M15 18l-6-6 6-6"/>',
    arrow_forward: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    sync: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/>',
    sync_alt: '<path d="M7 8h13M16 4l4 4-4 4"/><path d="M17 16H4M8 12l-4 4 4 4"/>',
    refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.7L20 8.5"/><path d="M20 4v4.5h-4.5"/>',
    restart_alt: '<path d="M20 12a8 8 0 1 1-2.3-5.7L20 8.5"/><path d="M20 4v4.5h-4.5"/>',
    rocket_launch: '<path d="M14.5 9.5L9.5 14.5"/><path d="M19.5 4.5c-4.5 0-8.2 1.8-11 4.6L6 11.5l6.5 6.5 2.4-2.5c2.8-2.8 4.6-6.5 4.6-11z"/><path d="M6 11.5l-2.5.5 2 2M12.5 18l-.5 2.5-2-2"/><circle cx="15" cy="9" r="1.2" fill="currentColor" stroke="none"/>',
    terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3.5 3L7 15M12.5 15h4.5"/>',
    play_circle: '<circle cx="12" cy="12" r="9"/><polygon points="10,8.5 16,12 10,15.5" fill="currentColor" stroke="none"/>',
    play_arrow: '<polygon points="8,6 18,12 8,18" fill="currentColor" stroke="none"/>',
    stop_circle: '<circle cx="12" cy="12" r="9"/><rect x="9" y="9" width="6" height="6" rx="1" fill="currentColor" stroke="none"/>',
    bolt: '<path d="M13 2L4.5 13h6.5l-1 9L19.5 11H13l0-9z"/>',
    speed: '<path d="M4.5 17a8.5 8.5 0 1 1 15 0"/><path d="M12 14l4-4"/><circle cx="12" cy="14" r="1.4" fill="currentColor" stroke="none"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2"/>',
    upload_file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5z"/><path d="M14 3v5h5M12 17v-6M9.5 13.5L12 11l2.5 2.5"/>',
    cloud_upload: '<path d="M7 18a4.5 4.5 0 0 1-.5-8.97A5.5 5.5 0 0 1 17.2 8 4 4 0 0 1 18 16h-2"/><path d="M12 20v-8M9 15l3-3 3 3"/>',
    cloud_download: '<path d="M7 18a4.5 4.5 0 0 1-.5-8.97A5.5 5.5 0 0 1 17.2 8 4 4 0 0 1 18 16h-2"/><path d="M12 12v8M9 17l3 3 3-3"/>',
    cloud_sync: '<path d="M7 17.5a4.2 4.2 0 0 1-.5-8.35A5.3 5.3 0 0 1 16.9 7.8 3.8 3.8 0 0 1 18 15.2"/><path d="M14.5 16.5a2.5 2.5 0 1 1-2.5-2.5"/><path d="M12 12.2v2.2h2.2"/>',
    cloud_done: '<path d="M7 18a4.5 4.5 0 0 1-.5-8.97A5.5 5.5 0 0 1 17.2 8 4 4 0 0 1 18 16H7z"/><path d="M9.5 13.5l1.7 1.7 3.8-3.8"/>',
    cloud_off: '<path d="M3 3l18 18"/><path d="M7 18h10a4 4 0 0 0 1-7.8A5.5 5.5 0 0 0 9.6 6.4M4.8 9.7A4.5 4.5 0 0 0 7 18"/>',
    download: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2"/>',
    publish: '<path d="M5 4h14M12 20V8M7 13l5-5 5 5"/>',
    account_tree: '<rect x="3" y="4" width="5" height="4" rx="1"/><rect x="16" y="4" width="5" height="4" rx="1"/><rect x="16" y="16" width="5" height="4" rx="1"/><path d="M8 6h8M12 6v12h4"/>',
    description: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
    folder_open: '<path d="M3 7a2 2 0 0 1 2-2h4.2l1.8 2H19a2 2 0 0 1 2 2v1H3V7z"/><path d="M3 10h18l-1.5 8a2 2 0 0 1-2 1.6H6.5a2 2 0 0 1-2-1.6L3 10z"/>',
    science: '<path d="M9 3h6M10 3v5.5L5.2 17a2 2 0 0 0 1.7 3h10.2a2 2 0 0 0 1.7-3L14 8.5V3"/><path d="M7.5 14h9"/>',
    content_copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    check_circle: '<circle cx="12" cy="12" r="9"/><path d="M8.5 12.3l2.4 2.4 4.8-5"/>',
    cancel: '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    error: '<circle cx="12" cy="12" r="9"/><path d="M12 8v4.5"/><circle cx="12" cy="16" r="0.9" fill="currentColor" stroke="none"/>',
    warning: '<path d="M12 3.5L2.8 19.5h18.4L12 3.5z"/><path d="M12 10v4.2"/><circle cx="12" cy="17" r="0.9" fill="currentColor" stroke="none"/>',
    warning_amber: '<path d="M12 3.5L2.8 19.5h18.4L12 3.5z"/><path d="M12 10v4.2"/><circle cx="12" cy="17" r="0.9" fill="currentColor" stroke="none"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="8" r="0.9" fill="currentColor" stroke="none"/>',
    delete: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-13M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"/>',
    delete_outline: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-13M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"/>',
    delete_sweep: '<path d="M3 7h10M4 7l.8 11a1.5 1.5 0 0 0 1.5 1.4h3.4a1.5 1.5 0 0 0 1.5-1.4L12 7M6.5 7V5h3v2"/><path d="M15 10h6M15 14h5M15 18h3"/>',
    network_check: '<path d="M4.5 11.5a11 11 0 0 1 15 0M7.5 14.5a6.8 6.8 0 0 1 9 0"/><circle cx="12" cy="18" r="1.4" fill="currentColor" stroke="none"/>',
    vital_signs: '<path d="M3 12h4l2.2-6 3.6 12 2.2-6H21"/>',
    monitoring: '<path d="M3 19h18M5 15l4-4 3.5 2.5L19 7"/>',
    key: '<circle cx="8" cy="12" r="3.5"/><path d="M11.5 12H21M18 12v3M15 12v2"/>',
    vpn_key: '<circle cx="8" cy="12" r="3.5"/><path d="M11.5 12H21M18 12v3M15 12v2"/>',
    vpn_lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.2" fill="currentColor" stroke="none"/>',
    shield_lock: '<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6L12 3z"/><rect x="9.5" y="11" width="5" height="4.2" rx="0.8"/><path d="M10.5 11V9.5a1.5 1.5 0 0 1 3 0V11"/>',
    verified: '<path d="M12 2.8l2.2 1.8 2.8-.3 1 2.6 2.4 1.5-.6 2.8 1.4 2.4-1.8 2.2.3 2.8-2.6 1-1.5 2.4-2.8-.6-2.4 1.4-2.2-1.8-2.8.3-1-2.6-2.4-1.5.6-2.8-1.4-2.4 1.8-2.2-.3-2.8 2.6-1 1.5-2.4 2.8.6z"/><path d="M8.8 12.2l2.1 2.1 4.4-4.5"/>',
    verified_user: '<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6L12 3z"/><path d="M9 12.2l2.2 2.2 4.2-4.4"/>',
    password: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="8" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="16" cy="12" r="1.1" fill="currentColor" stroke="none"/>',
    badge: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6.5 16a3 3 0 0 1 5 0M14 10h4M14 14h3"/>',
    star: '<polygon points="12,3.5 14.7,9 20.8,9.8 16.4,14 17.5,20 12,17.1 6.5,20 7.6,14 3.2,9.8 9.3,9" fill="currentColor" stroke="none"/>',
    star_outline: '<polygon points="12,3.5 14.7,9 20.8,9.8 16.4,14 17.5,20 12,17.1 6.5,20 7.6,14 3.2,9.8 9.3,9"/>',
    casino: '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="8.5" cy="8.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="8.5" cy="15.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1.1" fill="currentColor" stroke="none"/>',
    visibility: '<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.7"/>',
    visibility_off: '<path d="M3 3l18 18"/><path d="M10.5 6A10 10 0 0 1 21.5 12a12 12 0 0 1-3.2 4M6.7 6.8A12 12 0 0 0 2.5 12s3.5 6.5 9.5 6.5a9.7 9.7 0 0 0 3.5-.6"/>',
    palette: '<path d="M12 3a9 9 0 1 0 0 18h1.5a2.2 2.2 0 0 0 2.2-2.2c0-.6-.2-1.1-.6-1.5-.4-.4-.6-.9-.6-1.5a2 2 0 0 1 2-2H18a3 3 0 0 0 3-3A8.5 8.5 0 0 0 12 3z"/><circle cx="7.5" cy="10.5" r="1" fill="currentColor" stroke="none"/><circle cx="10.5" cy="7.5" r="1" fill="currentColor" stroke="none"/><circle cx="14.5" cy="7.5" r="1" fill="currentColor" stroke="none"/>',
    cable: '<path d="M5 7V4h4v3M7 7v6a3 3 0 0 0 3 3h4a3 3 0 0 1 3 3v1"/><path d="M15 17h4v3h-4v-3z"/><path d="M5 7h4v3H5V7z"/>',
    add: '<path d="M12 5v14M5 12h14"/>',
    add_circle: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
    add_box: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 8v8M8 12h8"/>',
    add_task: '<path d="M4 12.5l4.2 4.2L17 8"/><path d="M16 17h6M19 14v6"/>',
    save: '<path d="M5 4h11l3 3v13H5V4z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
    grid_view: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2"/>',
    table_rows: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9.5h18M3 14.5h18"/>',
    widgets: '<rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.8" y="3.8" width="6" height="6" rx="1" transform="rotate(45 16.8 6.8)"/>',
    database: '<ellipse cx="12" cy="6" rx="7.5" ry="2.8"/><path d="M4.5 6v6c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V6"/><path d="M4.5 12v6c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-6"/>',
    inventory_2: '<rect x="3" y="4" width="18" height="4.5" rx="1"/><path d="M5 8.5V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19V8.5M9.5 12.5h5"/>',
    laptop_mac: '<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 18.5h20"/>',
    receipt_long: '<path d="M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5V3z"/><path d="M9 8h6M9 12h6M9 16h4"/>',
    integration_instructions: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M10 10l-2 2 2 2M14 10l2 2-2 2"/>',
    troubleshoot: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5M8 11h2l1-2.2 1.8 4.4 1-2.2h1.2"/>',
    construction: '<path d="M14.5 6.5a4 4 0 0 0-5.4 5.4L4 17l3 3 5.1-5.1a4 4 0 0 0 5.4-5.4l-2.3 2.3-2-2 2.3-2.3z"/>',
    edit_note: '<path d="M4 6h11M4 10h11M4 14h7"/><path d="M15.5 15.5l4-4 1.5 1.5-4 4H15.5v-1.5z"/>',
    open_in_new: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    route: '<circle cx="6.5" cy="18" r="2.2"/><circle cx="17.5" cy="6" r="2.2"/><path d="M8.7 18H13a3 3 0 0 0 0-6h-2a3 3 0 0 1 0-6h4.3"/>',
    swap_vert: '<path d="M8 5v14M4.5 8.5L8 5l3.5 3.5"/><path d="M16 19V5M12.5 15.5L16 19l3.5-3.5"/>',
    filter_list_off: '<path d="M3 3l18 18"/><path d="M4 6h16M8 12h8M11 18h2"/>',
    progress_activity: '<path d="M12 3a9 9 0 1 1-9 9"/>',
    radio_button_unchecked: '<circle cx="12" cy="12" r="8.5"/>',
    running: '<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="8.5"/>',
    live: '<circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/><path d="M7.5 16.5a6.4 6.4 0 0 1 0-9M16.5 7.5a6.4 6.4 0 0 1 0 9"/>',
    light_mode: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/>',
    dark_mode: '<path d="M20.2 14.5A8.2 8.2 0 1 1 9.5 3.8a6.5 6.5 0 0 0 10.7 10.7z"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>',
    auto_awesome: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z"/>',
    compare_arrows: '<path d="M8 7h12M16 3l4 4-4 4"/><path d="M16 17H4M8 13l-4 4 4 4"/>',
    devices: '<rect x="2.5" y="5" width="13" height="9.5" rx="1.5"/><path d="M1.5 17h14"/><rect x="17" y="9" width="4.5" height="9.5" rx="1"/>',
    article: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    note_add: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5z"/><path d="M14 3v5h5M12 11v6M9 14h6"/>',
    folder_copy: '<path d="M5 7a2 2 0 0 1 2-2h3.5l1.6 1.8H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7z"/><path d="M2 10v8a2 2 0 0 0 2 2h11"/>',
    auto_fix_high: '<path d="M4 20L15 9M13 7l4 4"/><path d="M18 3l.8 2.2L21 6l-2.2.8L18 9l-.8-2.2L15 6l2.2-.8L18 3z"/><path d="M7 4l.5 1.5L9 6l-1.5.5L7 8l-.5-1.5L5 6l1.5-.5L7 4z"/>',
    storefront: '<path d="M4 9l1.5-5h13L20 9"/><path d="M4 9a2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0"/><path d="M5 11.5V20h14v-8.5M9.5 20v-5h5v5"/>',
    notifications: '<path d="M18 15V10a6 6 0 1 0-12 0v5l-2 2h16l-2-2z"/><path d="M10 19a2 2 0 0 0 4 0"/>',
    schedule: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
    layers: '<polygon points="12,3 21,8 12,13 3,8"/><path d="M3 13l9 5 9-5M3 17l9 5 9-5"/>',
    code: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>',
    memory: '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx="0.5"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4.2l1.8 2H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/>',
    send: '<path d="M21 3L10 14"/><path d="M21 3l-6.5 18-4-7.5L3 9.5 21 3z"/>',
    bookmark: '<path d="M6 4h12a1 1 0 0 1 1 1v16l-7-4-7 4V5a1 1 0 0 1 1-1z"/>',
    build: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.4 2.4-2.2-2.2 2.4-2.4z"/>',
    security: '<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6L12 3z"/>',
    webhook: '<circle cx="12" cy="6" r="2.2"/><circle cx="6.5" cy="16.5" r="2.2"/><circle cx="17.5" cy="16.5" r="2.2"/><path d="M10.7 7.8L7.6 14.5M13.3 7.8l3.1 6.7M8.7 16.5h6.6"/>',
    insights: '<path d="M3 18l5-6 4 3 7-9"/><circle cx="19" cy="6" r="1.5" fill="currentColor" stroke="none"/>',
    psychology: '<path d="M9.5 3A6.5 6.5 0 0 0 3 9.5c0 2.3 1.2 4.3 3 5.5V19a2 2 0 0 0 2 2h5v-3h2.5a2.5 2.5 0 0 0 2.5-2.5V13l2-1.5-2-2V9A6 6 0 0 0 12 3H9.5z"/><circle cx="9.5" cy="9.5" r="1.4"/><path d="M9.5 11v2.5M12 8.5l-1.3 1M13 11.5h-2"/>',
    smart_toy: '<rect x="4" y="7" width="16" height="12" rx="3"/><path d="M12 3v4M9 3h6M2 12h2M20 12h2"/><circle cx="9" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.2" fill="currentColor" stroke="none"/><path d="M9 16h6"/>',
    chat: '<path d="M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8l-4 4V5z"/><path d="M8 8.5h8M8 12.5h5"/>',
    bug_report: '<rect x="7" y="7" width="10" height="11" rx="5"/><path d="M9.5 7V5.5a2.5 2.5 0 0 1 5 0V7M4 9l3 1.5M20 9l-3 1.5M3.5 13h3.5M17 13h3.5M4 17l3-1.5M20 17l-3-1.5"/>',
    edit: '<path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M13.5 6.5l3 3"/>',
    health_and_safety: '<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6L12 3z"/><path d="M12 8.5v6M9 11.5h6"/>',
    archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19V8M10 12h4"/>',
    folder_zip: '<path d="M3 7a2 2 0 0 1 2-2h4.2l1.8 2H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/><path d="M14 9h2M14 12h2M14 15h2v2h-2z"/>',
    merge: '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="19" r="2"/><path d="M12 4v8M9 7l3-3 3 3M6 17c0-3.5 6-3.5 6-6M18 17c0-3.5-6-3.5-6-6"/>',
    call_split: '<path d="M12 20v-7M12 13L6 7M6 7h4.5M6 7v4.5M12 13l6-6M18 7h-4.5M18 7v4.5"/>',
    compare_arrows: '<path d="M4 9h11M12 6l3 3-3 3M20 15H9M12 12l-3 3 3 3"/>',
    backup: '<path d="M7 18a4.5 4.5 0 0 1-.5-8.97A5.5 5.5 0 0 1 17.2 8 4 4 0 0 1 18 16h-2"/><path d="M12 19v-7M9.5 14.5L12 12l2.5 2.5"/>',
    restore: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 8v4l2.5 2.5"/>',
    devices: '<rect x="3" y="5" width="13" height="10" rx="1.5"/><path d="M6 18h6M9 15v3"/><rect x="15" y="9" width="6" height="10" rx="1.2"/>',
    difference: '<path d="M13 3H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V7l-4-4z"/><path d="M8.5 9.5h4M10.5 7.5v4M8.5 14.5h4M19 8v11a2 2 0 0 1-2 2H8"/>',
    all_inclusive: '<path d="M18.2 8c-2.2 0-3.8 1.8-6.2 4s-4 4-6.2 4a3.8 3.8 0 1 1 0-7.6c2.2 0 3.8 1.8 6.2 4s4 4 6.2 4a3.8 3.8 0 1 0 0-7.6z"/>',
    hard_drive: '<rect x="3" y="13" width="18" height="7" rx="2"/><path d="M5.5 5h13L21 13H3L5.5 5z"/><circle cx="7" cy="16.5" r="1" fill="currentColor" stroke="none"/><circle cx="10.5" cy="16.5" r="1" fill="currentColor" stroke="none"/>'
  };

  var FALLBACK_PATH = '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="12" cy="12" r="2.5"/>';

  function buildSvg(name) {
    var inner = SVG_PATHS[name] || FALLBACK_PATH;
    return (
      '<svg class="wb-icon-svg" viewBox="0 0 24 24" width="1em" height="1em" ' +
      'fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" ' +
      'stroke-linejoin="round" aria-hidden="true" focusable="false">' +
      inner +
      '</svg>'
    );
  }

  function hydrateElement(el) {
    if (!el || el.nodeType !== 1) return;
    if (!el.classList || !el.classList.contains('material-symbols-outlined')) return;
    // Skip if already hydrated and no new plain text replaced it
    var rawText = '';
    for (var i = 0; i < el.childNodes.length; i++) {
      if (el.childNodes[i].nodeType === 3) {
        rawText += el.childNodes[i].nodeValue;
      }
    }
    var name = rawText.trim();
    if (!name) {
      if (el.querySelector('svg.wb-icon-svg')) return;
      name = el.getAttribute('data-icon') || '';
    }
    if (!name) return;
    el.setAttribute('data-icon', name);
    el.innerHTML = buildSvg(name);
  }

  function hydrateSubtree(root) {
    if (!root) return;
    if (root.nodeType === 1 && root.classList && root.classList.contains('material-symbols-outlined')) {
      hydrateElement(root);
    }
    if (typeof root.querySelectorAll === 'function') {
      var list = root.querySelectorAll('.material-symbols-outlined');
      for (var i = 0; i < list.length; i++) {
        hydrateElement(list[i]);
      }
    }
  }

  function injectIconCss() {
    if (document.getElementById('wb-vector-icons-css')) return;
    var style = document.createElement('style');
    style.id = 'wb-vector-icons-css';
    style.textContent =
      '.material-symbols-outlined {' +
      '  display: inline-flex;' +
      '  align-items: center;' +
      '  justify-content: center;' +
      '  width: 1em;' +
      '  height: 1em;' +
      '  vertical-align: middle;' +
      '  line-height: 1;' +
      '  flex-shrink: 0;' +
      '  font-style: normal;' +
      '  user-select: none;' +
      '}\n' +
      '.material-symbols-outlined .wb-icon-svg {' +
      '  width: 1em;' +
      '  height: 1em;' +
      '  display: block;' +
      '}\n';
    document.head.appendChild(style);
  }

  function startObserver() {
    injectIconCss();
    hydrateSubtree(document.body || document.documentElement);

    if (typeof MutationObserver === 'function') {
      var observer = new MutationObserver(function (mutations) {
        for (var i = 0; i < mutations.length; i++) {
          var m = mutations[i];
          if (m.type === 'childList') {
            if (m.target && m.target.classList && m.target.classList.contains('material-symbols-outlined')) {
              hydrateElement(m.target);
            }
            for (var j = 0; j < m.addedNodes.length; j++) {
              hydrateSubtree(m.addedNodes[j]);
            }
          } else if (m.type === 'characterData' && m.target && m.target.parentElement) {
            if (m.target.parentElement.classList && m.target.parentElement.classList.contains('material-symbols-outlined')) {
              hydrateElement(m.target.parentElement);
            }
          }
        }
      });
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        characterData: true
      });
    }
  }

  window.MCPRelayIcons = {
    hydrate: hydrateSubtree,
    registerIcon: function (name, svgInner) {
      if (name && svgInner) SVG_PATHS[name] = svgInner;
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver);
  } else {
    startObserver();
  }
})();
