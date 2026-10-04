import './context-menu.scss';

const useEffect = React.useEffect;
const useLayoutEffect = React.useLayoutEffect;
const useCallback = React.useCallback;
const useState = React.useState;
const useRef = React.useRef;

function ContextMenu(props) {
	// props:
	// items: [{html: '', label: '', callback: () => {}}, ...] // label or html is required, if both are provided, html will be used
	// x: number
	// y: number
	const menuRef = useRef(null);
	const [position, setPosition] = useState({x: props.x ?? 0, y: props.y ?? 0});

	useLayoutEffect(() => {
		const menu = menuRef.current;
		const {x, y} = position;
		const {width, height} = menu.getBoundingClientRect();
		const {innerWidth, innerHeight} = window;
		
		menu.style.left = '';
		menu.style.right = '';
		menu.style.top = '';
		menu.style.bottom = '';

		let anchor = '';

		if (x + width > innerWidth) {
			menu.style.right = `${innerWidth - x}px`;
			anchor += 'right';
		} else {
			menu.style.left = `${x}px`;
			anchor += 'left';
		}
		anchor += ' ';
		if (y + height > innerHeight) {
			menu.style.bottom = `${innerHeight - y}px`;
			anchor += 'bottom';
		} else {
			menu.style.top = `${y}px`;
			anchor += 'top';
		}
		menu.style.transformOrigin = anchor;
		// macOS 风格的轻微淡入 + 缩放，起点对齐点击位置
		menu.animate([
			{opacity: 0, transform: 'scale(0.96)'},
			{opacity: 1, transform: 'scale(1)'}
		], {
			duration: 120,
			easing: 'cubic-bezier(0.2, 0, 0, 1)',
			fill: 'forwards'
		});
	}, [position]);

	const closeMenu = useCallback(() => {
		menuRef.current.animate([
			{opacity: 1},
			{opacity: 0}
		], {
			duration: 150,
			easing: 'ease-out',
			fill: 'forwards'
		}).onfinish = () => {
			ReactDOM.unmountComponentAtNode(menuRef.current);
			menuRef.current.remove();
			props.parent.remove();
		}
	}, []);

	useEffect(() => {
		menuRef.current.focus();
		menuRef.current.addEventListener('blur', closeMenu);
		return () => {
			menuRef.current.removeEventListener('blur', closeMenu);
		}
	}, []);


	return ( 
		<div className="rnp-context-menu" tabIndex={0} ref={menuRef}>
			{props.items.map((item, index) => {
				if (item.divider) {
					return <div className="rnp-context-menu-devider" key={index} />;
				}
				// 预留对勾列：「✓ 」前缀拆为独立列，保证所有标签左对齐（macOS 菜单排布）
				const rawLabel = typeof item.label === 'string' ? item.label : '';
				const isChecked = !item.html && rawLabel.startsWith('✓ ');
				const displayLabel = isChecked ? rawLabel.slice(2) : rawLabel;
				// 无回调的条目（如锁定的 VIP 档位）视为禁用项
				const isDisabled = !item.callback;
				const className = 'rnp-context-menu-item'
					+ (isChecked ? ' is-checked' : '')
					+ (isDisabled ? ' is-disabled' : '');
				return (
					<div
						key={index}
						className={className}
						onClick={
							() => {
								if (isDisabled) return;
								item.callback();
								closeMenu();
							}
						}
					>
						<span className="rnp-context-menu-item-check">{isChecked ? '✓' : ''}</span>
						<span className="rnp-context-menu-item-label">
							{item.html ? <span dangerouslySetInnerHTML={{__html: item.html}} /> : displayLabel}
						</span>
					</div>
				);
			})}
		</div>
	)
}

export function showContextMenu(x, y, items) {
	const div = document.createElement('div');
	document.body.appendChild(div);
	ReactDOM.render(<ContextMenu items={items} x={x} y={y} parent={div} />, div);
}